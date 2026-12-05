import {
  BoxRenderable,
  type CliRenderer,
  createCliRenderer,
  type KeyEvent,
  type PasteEvent,
  TextAttributes,
  TextRenderable,
} from '@opentui/core';
import {
  Context,
  DateTime,
  Duration,
  Effect,
  Equal,
  Fiber,
  FiberHandle,
  Layer,
  Option,
  Queue,
  Ref,
  Scope,
  Stream,
  type Cause,
} from 'effect';
import { ConfigStore } from '../data/config';
import type { Project, ViewMode } from '../data/schema';
import { ProjectStore } from '../data/storage';
import { TuiError } from '../errors';
import { Clipboard } from './clipboard';
import { ensureValidSelection } from './navigation';
import { reduce, type ReducerContext } from './reducer';
import { describeDialog, formatBreadcrumb, formatList, formatZen, KEY_HINTS } from './render';
import { type Action, type AppState, createAppState, type KeyPress, Message } from './state';

const COLORS = {
  muted: '#888888',
  hints: '#666666',
  border: '#666666',
  feedback: '#FFAA00',
  dialogText: '#FFFFFF',
  dialogBackground: '#1a1a1a',
} as const;

const FEEDBACK_DURATION = Duration.millis(1500);

/** Rows taken by the breadcrumb, the feedback line, and the key hints. */
const CHROME_ROWS = 6;

/** Why the screen refuses to start without a terminal: opentui would wait forever for keys. */
export const NOT_A_TERMINAL =
  "The interactive screen needs a terminal. To print a project's tasks, run 'dft tree <name>'.";

/** Fails unless both stdin and stdout are terminals. */
export function requireTerminal(streams: {
  readonly stdin: { readonly isTTY?: boolean };
  readonly stdout: { readonly isTTY?: boolean };
}): Effect.Effect<void, TuiError> {
  return streams.stdin.isTTY === true && streams.stdout.isTTY === true
    ? Effect.void
    : Effect.fail(new TuiError({ cause: new Error(NOT_A_TERMINAL) }));
}

/** The terminal renderer the screen draws on. Tests provide opentui's test renderer. */
export class TuiRenderer extends Context.Service<
  TuiRenderer,
  { readonly create: Effect.Effect<CliRenderer, TuiError, Scope.Scope> }
>()('dft/tui/TuiRenderer') {
  /** Wraps a renderer someone else made; the scope still destroys it. */
  static readonly fromRenderer = (create: Effect.Effect<CliRenderer, TuiError>) =>
    TuiRenderer.of({
      create: Effect.acquireRelease(create, (renderer) =>
        Effect.sync(() => {
          if (!renderer.isDestroyed) renderer.destroy();
        })
      ),
    });

  static readonly layer = Layer.succeed(
    TuiRenderer,
    TuiRenderer.fromRenderer(
      requireTerminal(process).pipe(
        Effect.andThen(
          Effect.tryPromise({
            try: () => createCliRenderer({ exitOnCtrlC: true, useMouse: false }),
            catch: (cause) => new TuiError({ cause }),
          })
        )
      )
    )
  );
}

function toKeyPress(key: KeyEvent): KeyPress {
  return {
    name: key.name,
    sequence: key.sequence,
    ctrl: key.ctrl,
    meta: key.meta,
    super: key.super === true,
  };
}

/** The text renderables, and how to draw a state on them. Drawing after the screen closed does nothing. */
export function makeView(renderer: CliRenderer): (state: AppState) => void {
  const breadcrumb = new TextRenderable(renderer, {
    id: 'breadcrumb',
    content: '',
    fg: COLORS.muted,
    position: 'absolute',
    left: 1,
    top: 0,
  });
  const list = new TextRenderable(renderer, {
    id: 'list',
    content: '',
    fg: COLORS.muted,
    position: 'absolute',
    left: 1,
    top: 2,
  });
  const feedback = new TextRenderable(renderer, {
    id: 'feedback',
    content: '',
    fg: COLORS.feedback,
    attributes: TextAttributes.BOLD,
    position: 'absolute',
    left: 2,
    top: 0,
  });
  const hints = new TextRenderable(renderer, {
    id: 'hints',
    content: KEY_HINTS,
    fg: COLORS.hints,
    position: 'absolute',
    left: 1,
    top: 0,
  });
  for (const node of [breadcrumb, list, feedback, hints]) renderer.root.add(node);
  let dialogBox: BoxRenderable | null = null;

  return (state) => {
    if (renderer.isDestroyed) return;
    const width = renderer.terminalWidth;
    const height = renderer.terminalHeight;
    breadcrumb.content = formatBreadcrumb(state, width);
    list.content =
      state.viewMode === 'zen'
        ? formatZen(state, width)
        : formatList(state, width, height - CHROME_ROWS);
    feedback.top = height - 3;
    feedback.content = Option.getOrElse(state.feedback, () => '');
    hints.top = height - 1;

    if (dialogBox) {
      renderer.root.remove(dialogBox);
      dialogBox.destroy();
      dialogBox = null;
    }
    if (Option.isNone(state.dialog)) return;
    // opentui refuses a width below 1, which `width - 4` gives in a terminal of 4 columns or fewer.
    const boxWidth = Math.max(1, Math.min(50, width - 4));
    const view = describeDialog(state, state.dialog.value, boxWidth);
    dialogBox = new BoxRenderable(renderer, {
      id: 'dialog',
      width: boxWidth,
      height: view.height,
      position: 'absolute',
      left: Math.floor((width - boxWidth) / 2),
      top: Math.floor((height - view.height) / 2),
      backgroundColor: COLORS.dialogBackground,
      borderStyle: 'single',
      borderColor: COLORS.border,
      title: view.title,
      titleAlignment: 'left',
      padding: 1,
    });
    dialogBox.add(
      new TextRenderable(renderer, { id: 'dialog-body', content: view.body, fg: COLORS.dialogText })
    );
    renderer.root.add(dialogBox);
  };
}

const reducerContext: ReducerContext = {
  newId: () => crypto.randomUUID(),
  now: () => DateTime.formatIso(DateTime.nowUnsafe()),
};

/**
 * Runs the interactive screen until the user quits.
 *
 * opentui's events go into a queue as messages. One fiber takes each message, runs the pure
 * `reduce`, draws the new state, and runs the actions. Saves go through a second queue, so they
 * land in order, and quitting waits for the last one.
 */
export const runTui = Effect.fn('runTui')(function* (project: Project, viewMode: ViewMode) {
  const projects = yield* ProjectStore;
  const config = yield* ConfigStore;
  const clipboard = yield* Clipboard;
  const renderer = yield* (yield* TuiRenderer).create;

  // Counted only once the screen has started. A failed config write only loses the count.
  yield* config.recordOpen(project.project_name).pipe(Effect.ignore);

  const draw = makeView(renderer);
  const messages = yield* Queue.unbounded<Message>();
  const saves = yield* Queue.unbounded<Project, Cause.Done>();
  const feedbackTimer = yield* FiberHandle.make();
  const state = yield* Ref.make(ensureValidSelection(createAppState(project, viewMode)));
  const scope = yield* Scope.Scope;
  const send = (message: Message) => Queue.offer(messages, message);

  // The file as this screen last read or wrote it. A save that finds anything else on disk, such
  // as another dft's change or a deleted file, is refused rather than overwriting it, as vim does.
  const lastSeen = yield* Ref.make(yield* projects.version(project.project_name));
  const saveIfUnchanged = Effect.fn('saveIfUnchanged')(function* (next: Project) {
    const onDisk = yield* projects.version(next.project_name);
    if (!Equal.equals(onDisk, yield* Ref.get(lastSeen))) {
      yield* send(Message.SaveConflict());
      return;
    }
    yield* projects.save(next);
    yield* Ref.set(lastSeen, yield* projects.version(next.project_name));
  });

  const saveWorker = yield* Stream.fromQueue(saves).pipe(
    Stream.runForEach((next) =>
      saveIfUnchanged(next).pipe(Effect.catch(() => send(Message.SaveFailed())))
    ),
    Effect.forkScoped
  );

  const run = (action: Action): Effect.Effect<void> => {
    switch (action._tag) {
      case 'Save':
        return Queue.offer(saves, action.project);
      case 'SaveViewMode':
        return config
          .save({ viewMode: action.viewMode })
          .pipe(Effect.catch(() => send(Message.ViewSaveFailed())));
      case 'Copy':
        return clipboard.copy(action.text).pipe(
          Effect.flatMap((ok) => send(Message.Copied({ ok }))),
          Effect.forkIn(scope),
          Effect.asVoid
        );
      case 'ExpireFeedback':
        return FiberHandle.run(
          feedbackTimer,
          Effect.sleep(FEEDBACK_DURATION).pipe(Effect.andThen(send(Message.FeedbackExpired())))
        ).pipe(Effect.asVoid);
      case 'Quit':
        return Effect.sync(() => {
          renderer.destroy();
        });
    }
  };

  const loop = yield* Effect.gen(function* () {
    const message = yield* Queue.take(messages);
    const [next, actions] = reduce(yield* Ref.get(state), message, reducerContext);
    yield* Ref.set(state, next);
    draw(next);
    yield* Effect.forEach(actions, run, { discard: true });
  }).pipe(Effect.forever, Effect.forkScoped);

  renderer.keyInput.on('keypress', (key: KeyEvent) => {
    Queue.offerUnsafe(messages, Message.Key({ key: toKeyPress(key) }));
  });
  renderer.keyInput.on('paste', (event: PasteEvent) => {
    Queue.offerUnsafe(messages, Message.Paste({ text: new TextDecoder().decode(event.bytes) }));
  });
  renderer.on('resize', () => {
    Queue.offerUnsafe(messages, Message.Resized());
  });
  draw(yield* Ref.get(state));

  // Finishes the saves already queued. It also runs on an interrupt, such as SIGINT or SIGTERM,
  // so a change made just before the signal still reaches the file.
  const finishSaves = Queue.end(saves).pipe(Effect.andThen(Fiber.join(saveWorker)));

  // The loop only ends by failing, so this waits for the screen to close or the loop to crash.
  yield* Effect.raceFirst(
    Effect.promise(() => renderer.closed),
    Fiber.join(loop).pipe(Effect.orDie)
  ).pipe(Effect.ensuring(finishSaves));
}, Effect.scoped);
