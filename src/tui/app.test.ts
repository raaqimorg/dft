import { describe, expect, test } from 'bun:test';
import { createTestRenderer, type TestRendererSetup } from '@opentui/core/testing';
import { Effect, Fiber, Layer } from 'effect';
import { defaultCommand } from '../commands/default';
import { openCommand } from '../commands/open';
import { ConfigStore } from '../data/config';
import { ProjectStore } from '../data/storage';
import { TuiError } from '../errors';
import { fakeClipboard, runTest, storedProject, storedTask } from '../test-layers';
import { makeView, NOT_A_TERMINAL, requireTerminal, runTui, TuiRenderer } from './app';
import type { Clipboard } from './clipboard';
import { createAppState } from './state';

type Screen = {
  readonly setup: TestRendererSetup;
  readonly copied: Array<string>;
  readonly layer: Layer.Layer<TuiRenderer | Clipboard>;
};

async function makeScreen(width = 70, height = 20): Promise<Screen> {
  const setup = await createTestRenderer({ width, height, exitOnCtrlC: true });
  const copied: Array<string> = [];
  const layer = Layer.mergeAll(
    Layer.succeed(TuiRenderer, TuiRenderer.fromRenderer(Effect.succeed(setup.renderer))),
    fakeClipboard(copied)
  );
  return { setup, copied, layer };
}

/** Renders until the frame contains `text`, or fails after about two seconds. */
const waitForText = (screen: Screen, text: string) =>
  Effect.promise(async () => {
    for (let attempt = 0; attempt < 200; attempt += 1) {
      // oxlint-disable-next-line no-await-in-loop -- each pass waits for the screen to catch up
      await screen.setup.renderOnce();
      if (screen.setup.captureCharFrame().includes(text)) return;
      // oxlint-disable-next-line no-await-in-loop -- see above
      await Bun.sleep(10);
    }
    throw new Error(`"${text}" never appeared. Last frame:\n${screen.setup.captureCharFrame()}`);
  });

/** Renders until the frame no longer contains `text`, or fails after about two seconds. */
const waitForNoText = (screen: Screen, text: string) =>
  Effect.promise(async () => {
    for (let attempt = 0; attempt < 200; attempt += 1) {
      // oxlint-disable-next-line no-await-in-loop -- each pass waits for the screen to catch up
      await screen.setup.renderOnce();
      if (!screen.setup.captureCharFrame().includes(text)) return;
      // oxlint-disable-next-line no-await-in-loop -- see above
      await Bun.sleep(10);
    }
    throw new Error(`"${text}" never went away. Last frame:\n${screen.setup.captureCharFrame()}`);
  });

const press = (screen: Screen, ...keys: ReadonlyArray<string>) =>
  Effect.promise(() => screen.setup.mockInput.pressKeys([...keys]));

const typeText = (screen: Screen, text: string) =>
  Effect.promise(() => screen.setup.mockInput.typeText(text));

const ship = () => storedProject([storedTask('Ship', [storedTask('Docs')]), storedTask('Test')]);

const check = (stdin: boolean, stdout: boolean) =>
  Effect.runPromise(
    Effect.match(requireTerminal({ stdin: { isTTY: stdin }, stdout: { isTTY: stdout } }), {
      onFailure: (error) => error.message,
      onSuccess: () => 'ok',
    })
  );

describe('requireTerminal', () => {
  test('passes only when stdin and stdout are both terminals', async () => {
    expect(await check(true, true)).toBe('ok');
    expect(await check(false, true)).toBe(NOT_A_TERMINAL);
    expect(await check(true, false)).toBe(NOT_A_TERMINAL);
  });

  test('treats a stream without isTTY as no terminal', async () => {
    expect(
      await Effect.runPromise(Effect.flip(requireTerminal({ stdin: {}, stdout: { isTTY: true } })))
    ).toBeInstanceOf(TuiError);
  });
});

describe('makeView', () => {
  test('draws nothing once the screen is closed', async () => {
    // Ctrl+C closes the screen and still delivers the key, so one more draw can follow.
    const { renderer } = await createTestRenderer({ width: 40, height: 10 });
    const draw = makeView(renderer);
    renderer.destroy();
    expect(() => {
      draw(createAppState(ship(), 'zen'));
    }).not.toThrow();
  });
});

describe('runTui', () => {
  test('shows the selected task, moves, and closes on q', async () => {
    const screen = await makeScreen();
    await runTest(
      Effect.gen(function* () {
        const fiber = yield* Effect.forkChild(runTui(ship(), 'zen'));
        yield* waitForText(screen, '> Ship [1]');
        yield* press(screen, 'j');
        yield* waitForText(screen, '> Test');
        yield* press(screen, 'q');
        yield* Fiber.join(fiber);
      }).pipe(Effect.provide(screen.layer))
    );
    expect(screen.setup.renderer.isDestroyed).toBe(true);
  });

  test('closes cleanly on Ctrl+C', async () => {
    const screen = await makeScreen();
    await runTest(
      Effect.gen(function* () {
        const fiber = yield* Effect.forkChild(runTui(ship(), 'zen'));
        yield* waitForText(screen, '> Ship');
        yield* Effect.sync(() => {
          screen.setup.mockInput.pressCtrlC();
        });
        yield* Fiber.join(fiber);
      }).pipe(Effect.provide(screen.layer))
    );
    expect(screen.setup.renderer.isDestroyed).toBe(true);
  });

  test('saves a new task before it returns', async () => {
    const screen = await makeScreen();
    const project = ship();
    const saved = await runTest(
      Effect.gen(function* () {
        const store = yield* ProjectStore;
        yield* store.save(project);
        const fiber = yield* Effect.forkChild(runTui(project, 'list'));
        yield* waitForText(screen, 'Ship');
        yield* press(screen, 'n');
        yield* waitForText(screen, 'New Task');
        yield* typeText(screen, 'Release');
        yield* press(screen, 'RETURN');
        yield* waitForText(screen, 'Created task');
        yield* press(screen, 'q');
        yield* Fiber.join(fiber);
        return yield* store.load('plan');
      }).pipe(Effect.provide(screen.layer))
    );
    expect(saved.root.children.map((task) => task.title)).toEqual(['Ship', 'Test', 'Release']);
  });

  test('finishes a save still in the queue when interrupted, as a signal does', async () => {
    const screen = await makeScreen();
    const project = ship();
    const saved = await runTest(
      Effect.gen(function* () {
        const store = yield* ProjectStore;
        yield* store.save(project);
        // A slow disk: the save is still running when the interrupt arrives.
        const slowStore = ProjectStore.of({
          ...store,
          save: (next) => Effect.sleep('200 millis').pipe(Effect.andThen(store.save(next))),
        });
        const fiber = yield* Effect.forkChild(
          runTui(project, 'list').pipe(Effect.provideService(ProjectStore, slowStore))
        );
        yield* waitForText(screen, 'Ship');
        yield* press(screen, 'n');
        yield* waitForText(screen, 'New Task');
        yield* typeText(screen, 'Release');
        yield* press(screen, 'RETURN');
        yield* waitForText(screen, 'Created task');
        yield* Fiber.interrupt(fiber);
        return yield* store.load('plan');
      }).pipe(Effect.provide(screen.layer))
    );
    expect(saved.root.children.map((task) => task.title)).toEqual(['Ship', 'Test', 'Release']);
    expect(screen.setup.renderer.isDestroyed).toBe(true);
  });

  test('pastes into the new task title', async () => {
    const screen = await makeScreen();
    const project = ship();
    const saved = await runTest(
      Effect.gen(function* () {
        const store = yield* ProjectStore;
        yield* store.save(project);
        const fiber = yield* Effect.forkChild(runTui(project, 'list'));
        yield* waitForText(screen, 'Ship');
        yield* press(screen, 'n');
        yield* waitForText(screen, 'New Task');
        yield* Effect.promise(() => screen.setup.mockInput.pasteBracketedText('Pasted\ntitle'));
        yield* waitForText(screen, 'Pasted title');
        yield* press(screen, 'RETURN');
        yield* waitForText(screen, 'Created task');
        yield* press(screen, 'q');
        yield* Fiber.join(fiber);
        return yield* store.load('plan');
      }).pipe(Effect.provide(screen.layer))
    );
    expect(saved.root.children.map((task) => task.title)).toContain('Pasted title');
  });

  test('redraws the list to fit a smaller terminal', async () => {
    const screen = await makeScreen();
    const tasks = Array.from({ length: 10 }, (_, index) => storedTask(`Task ${index + 1}`));
    await runTest(
      Effect.gen(function* () {
        const fiber = yield* Effect.forkChild(runTui(storedProject(tasks), 'list'));
        yield* waitForText(screen, 'Task 10');
        yield* Effect.sync(() => {
          screen.setup.resize(70, 8);
        });
        yield* waitForNoText(screen, 'Task 10');
        yield* press(screen, 'q');
        yield* Fiber.join(fiber);
      }).pipe(Effect.provide(screen.layer))
    );
  });

  test('opens a dialog in a terminal too narrow for its box', async () => {
    const screen = await makeScreen();
    await runTest(
      Effect.gen(function* () {
        const fiber = yield* Effect.forkChild(runTui(ship(), 'list'));
        yield* waitForText(screen, 'Ship');
        yield* Effect.sync(() => {
          screen.setup.resize(3, 10);
        });
        yield* press(screen, 'n');
        // Nothing fits in 3 columns to wait for, so this gives the screen time to draw the dialog.
        yield* Effect.sleep('100 millis');
        // Grows the screen back so the dialog can be seen and closed.
        yield* Effect.sync(() => {
          screen.setup.resize(70, 20);
        });
        yield* waitForText(screen, 'New Task');
        yield* press(screen, 'ESCAPE');
        yield* waitForNoText(screen, 'New Task');
        yield* press(screen, 'q');
        yield* Fiber.join(fiber);
      }).pipe(Effect.provide(screen.layer))
    );
    expect(screen.setup.renderer.isDestroyed).toBe(true);
  });

  test('keeps an open dialog when the terminal shrinks to one column', async () => {
    const screen = await makeScreen();
    await runTest(
      Effect.gen(function* () {
        const fiber = yield* Effect.forkChild(runTui(ship(), 'list'));
        yield* waitForText(screen, 'Ship');
        yield* press(screen, 'n');
        yield* waitForText(screen, 'New Task');
        yield* Effect.sync(() => {
          screen.setup.resize(1, 1);
        });
        // Nothing fits in one cell to wait for, so this gives the screen time to redraw at 1x1.
        yield* Effect.sleep('100 millis');
        yield* Effect.sync(() => {
          screen.setup.resize(70, 20);
        });
        yield* waitForText(screen, 'New Task');
        yield* press(screen, 'ESCAPE');
        yield* waitForNoText(screen, 'New Task');
        yield* press(screen, 'q');
        yield* Fiber.join(fiber);
      }).pipe(Effect.provide(screen.layer))
    );
    expect(screen.setup.renderer.isDestroyed).toBe(true);
  });

  test('copies the title with Cmd+C and reports it', async () => {
    const screen = await makeScreen();
    await runTest(
      Effect.gen(function* () {
        const fiber = yield* Effect.forkChild(runTui(ship(), 'zen'));
        yield* waitForText(screen, '> Ship');
        yield* Effect.sync(() => {
          screen.setup.mockInput.pressKey('c', { meta: true });
        });
        yield* waitForText(screen, 'Copied');
        yield* press(screen, 'q');
        yield* Fiber.join(fiber);
      }).pipe(Effect.provide(screen.layer))
    );
    expect(screen.copied).toEqual(['Ship']);
  });

  test('saves the view mode to the config', async () => {
    const screen = await makeScreen();
    const config = await runTest(
      Effect.gen(function* () {
        const fiber = yield* Effect.forkChild(runTui(ship(), 'zen'));
        yield* waitForText(screen, '> Ship');
        yield* press(screen, 'm');
        yield* waitForText(screen, 'List view');
        yield* waitForText(screen, '  Test');
        yield* press(screen, 'q');
        yield* Fiber.join(fiber);
        return yield* (yield* ConfigStore).load;
      }).pipe(Effect.provide(screen.layer))
    );
    expect(config.viewMode).toBe('list');
  });

  test('does not overwrite a change made outside the screen', async () => {
    const screen = await makeScreen();
    const project = ship();
    const saved = await runTest(
      Effect.gen(function* () {
        const store = yield* ProjectStore;
        yield* store.save(project);
        const fiber = yield* Effect.forkChild(runTui(project, 'list'));
        yield* waitForText(screen, 'Ship');
        yield* store.save({ ...project, root: { ...project.root, children: [] } });
        yield* press(screen, 'd');
        yield* waitForText(screen, 'Not saved');
        yield* press(screen, 'q');
        yield* Fiber.join(fiber);
        return yield* store.load('plan');
      }).pipe(Effect.provide(screen.layer))
    );
    expect(saved.root.children).toEqual([]);
  });

  test('does not bring back a project deleted outside the screen', async () => {
    const screen = await makeScreen();
    const project = ship();
    const exists = await runTest(
      Effect.gen(function* () {
        const store = yield* ProjectStore;
        yield* store.save(project);
        const fiber = yield* Effect.forkChild(runTui(project, 'list'));
        yield* waitForText(screen, 'Ship');
        yield* store.remove('plan');
        yield* press(screen, 'd');
        yield* waitForText(screen, 'Not saved');
        yield* press(screen, 'q');
        yield* Fiber.join(fiber);
        return yield* store.exists('plan');
      }).pipe(Effect.provide(screen.layer))
    );
    expect(exists).toBe(false);
  });

  test('fails with TuiError when the screen cannot start', async () => {
    const noScreen = Layer.mergeAll(
      Layer.succeed(
        TuiRenderer,
        TuiRenderer.fromRenderer(Effect.fail(new TuiError({ cause: new Error('no terminal') })))
      ),
      fakeClipboard([])
    );
    const error = await runTest(Effect.flip(runTui(ship(), 'zen')).pipe(Effect.provide(noScreen)));
    expect(error._tag).toBe('TuiError');
    expect(error.message).toBe('no terminal');
  });
});

describe('openCommand', () => {
  test('opens the project and counts the open', async () => {
    const screen = await makeScreen();
    const config = await runTest(
      Effect.gen(function* () {
        yield* (yield* ProjectStore).save(ship());
        const fiber = yield* Effect.forkChild(openCommand('PLAN'));
        yield* waitForText(screen, '> Ship');
        yield* press(screen, 'q');
        yield* Fiber.join(fiber);
        return yield* (yield* ConfigStore).load;
      }).pipe(Effect.provide(screen.layer))
    );
    expect(config.lastOpenedProject).toBe('plan');
    expect(config.openCounts).toEqual({ plan: 1 });
  });

  test('does not count an open when the screen cannot start', async () => {
    const noScreen = Layer.mergeAll(
      Layer.succeed(
        TuiRenderer,
        TuiRenderer.fromRenderer(Effect.fail(new TuiError({ cause: new Error('no terminal') })))
      ),
      fakeClipboard([])
    );
    const config = await runTest(
      Effect.gen(function* () {
        yield* (yield* ProjectStore).save(ship());
        yield* Effect.flip(openCommand('plan'));
        return yield* (yield* ConfigStore).load;
      }).pipe(Effect.provide(noScreen))
    );
    expect(config.openCounts).toEqual({});
    expect(config.lastOpenedProject).toBeUndefined();
  });

  test('fails with ProjectNotFound before the screen starts', async () => {
    const screen = await makeScreen();
    const error = await runTest(
      Effect.flip(openCommand('nope')).pipe(Effect.provide(screen.layer))
    );
    expect(error._tag).toBe('ProjectNotFound');
    expect(screen.setup.renderer.isDestroyed).toBe(false);
    await screen.setup.dispose();
  });
});

describe('defaultCommand', () => {
  test('reopens the last project opened', async () => {
    const screen = await makeScreen();
    await runTest(
      Effect.gen(function* () {
        yield* (yield* ProjectStore).save(ship());
        yield* (yield* ProjectStore).save(storedProject([storedTask('Other')], 'notes'));
        yield* (yield* ConfigStore).save({ lastOpenedProject: 'notes' });
        const fiber = yield* Effect.forkChild(defaultCommand);
        yield* waitForText(screen, '> Other');
        yield* press(screen, 'q');
        yield* Fiber.join(fiber);
      }).pipe(Effect.provide(screen.layer))
    );
  });

  test('opens the most opened project when the last one is gone', async () => {
    const screen = await makeScreen();
    await runTest(
      Effect.gen(function* () {
        yield* (yield* ProjectStore).save(ship());
        yield* (yield* ConfigStore).save({ lastOpenedProject: 'gone', openCounts: { plan: 2 } });
        const fiber = yield* Effect.forkChild(defaultCommand);
        yield* waitForText(screen, '> Ship');
        yield* press(screen, 'q');
        yield* Fiber.join(fiber);
      }).pipe(Effect.provide(screen.layer))
    );
  });
});
