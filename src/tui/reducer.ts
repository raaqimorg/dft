import { Array as Arr, Option, Result } from 'effect';
import {
  addChild,
  editTitle,
  getValidMoveTargets,
  moveNode,
  newNode,
  removeNode,
  searchNodes,
  toggleStatus,
} from '../data/nodes';
import { MAX_DEPTH, type Node } from '../data/schema';
import { validateTitle } from '../data/validation';
import {
  diveIn,
  ensureValidSelection,
  getCurrentParent,
  getSelectedIndex,
  getSelectedNode,
  goBack,
  moveDown,
  moveUp,
  type NavigationResult,
  navigateToNode,
  selectNearest,
} from './navigation';
import { toTaskChoice } from './render';
import {
  Action,
  type AppState,
  type ConfirmDialog,
  Dialog,
  type KeyPress,
  type Message,
  type MoveDialog,
  type PickerDialog,
  type SearchDialog,
  type TitleDialog,
} from './state';
import { eraseLastCharacter, typeIntoField } from './text-input';

/** Where new ids and times come from, so the reducer stays pure. */
export type ReducerContext = {
  readonly newId: () => string;
  readonly now: () => string;
};

/** The next state and the actions the screen runs. */
export type Step = readonly [AppState, ReadonlyArray<Action>];

const NOTHING_SELECTED = 'Nothing selected';

export function keyName(key: KeyPress): string {
  return key.name === '' ? key.sequence : key.name.toLowerCase();
}

function isEnter(name: string): boolean {
  return name === 'return' || name === 'enter';
}

function isErase(name: string): boolean {
  return name === 'backspace' || name === 'delete';
}

function stay(state: AppState): Step {
  return [state, []];
}

/** Shows `text` on the feedback line, which clears itself after a short delay. */
function withFeedback(state: AppState, text: string, actions: ReadonlyArray<Action> = []): Step {
  return [{ ...state, feedback: Option.some(text) }, [...actions, Action.ExpireFeedback()]];
}

function openDialog(state: AppState, dialog: Dialog): Step {
  return stay({ ...state, dialog: Option.some(dialog) });
}

function closeDialog(state: AppState): AppState {
  return { ...state, dialog: Option.none() };
}

function setDialog(state: AppState, dialog: Dialog): AppState {
  return { ...state, dialog: Option.some(dialog) };
}

/** The state with a new task tree, and the action that saves it. */
function changeTree(state: AppState, root: Node): readonly [AppState, Action] {
  const project = { ...state.project, root };
  return [{ ...state, project }, Action.Save({ project })];
}

function navigate(state: AppState, result: NavigationResult): Step {
  return Result.match(result, {
    onSuccess: stay,
    onFailure: (feedback) => withFeedback(state, feedback),
  });
}

function withSelection(state: AppState, f: (selected: Node) => Step): Step {
  return Option.match(getSelectedNode(state), {
    onNone: () => withFeedback(state, NOTHING_SELECTED),
    onSome: f,
  });
}

function toggleDone(state: AppState, ctx: ReducerContext): Step {
  return withSelection(state, (selected) => {
    const [next, save] = changeTree(
      state,
      toggleStatus(state.project.root, selected.id, ctx.now())
    );
    return withFeedback(next, selected.status === 'done' ? 'Marked open' : 'Done', [save]);
  });
}

function toggleViewMode(state: AppState): Step {
  const viewMode = state.viewMode === 'zen' ? 'list' : 'zen';
  return withFeedback({ ...state, viewMode }, viewMode === 'zen' ? 'Zen view' : 'List view', [
    Action.SaveViewMode({ viewMode }),
  ]);
}

function onBrowseKey(state: AppState, key: KeyPress, ctx: ReducerContext): Step {
  const name = keyName(key);
  if (name === 'c' && (key.meta || key.super)) {
    return Option.match(getSelectedNode(state), {
      onNone: () => stay(state),
      onSome: (selected) => [state, [Action.Copy({ text: selected.title })]],
    });
  }
  switch (name) {
    case 'up':
    case 'k':
      return navigate(state, moveUp(state));
    case 'down':
    case 'j':
      return navigate(state, moveDown(state));
    case 'right':
    case 'l':
    case 'return':
    case 'enter':
    case 'space':
      return navigate(state, diveIn(state));
    case 'left':
    case 'h':
      return navigate(state, goBack(state));
    case 'n':
      // A new task goes one level below the tasks entered so far.
      if (state.path.length >= MAX_DEPTH) {
        return withFeedback(state, `Tasks can nest at most ${MAX_DEPTH} levels deep`);
      }
      return openDialog(
        state,
        Dialog.NewTask({ input: '', error: Option.none(), focus: 'confirm' })
      );
    case 'e':
      return withSelection(state, (selected) =>
        openDialog(
          state,
          Dialog.EditTask({ input: selected.title, error: Option.none(), focus: 'confirm' })
        )
      );
    case 'd':
      return toggleDone(state, ctx);
    case 'x':
      return withSelection(state, () => openDialog(state, Dialog.DeleteTask({ focus: 'confirm' })));
    case 'v':
      return withSelection(state, (selected) =>
        openDialog(
          state,
          Dialog.MoveTask({
            nodeId: selected.id,
            targets: getValidMoveTargets(state.project.root, selected.id).map((choice) =>
              toTaskChoice(choice)
            ),
            index: 0,
          })
        )
      );
    case '/':
    case 'f':
      return openDialog(state, Dialog.Search({ query: '', results: [], index: 0 }));
    case 'm':
      return toggleViewMode(state);
    case '?':
      return openDialog(state, Dialog.Help());
    case 'q':
      return [state, [Action.Quit()]];
    default:
      return stay(state);
  }
}

/** Esc, Tab, and Enter for any dialog with Confirm and Cancel buttons. None for other keys. */
function onConfirmKey(
  state: AppState,
  dialog: ConfirmDialog,
  name: string,
  confirm: () => Step
): Option.Option<Step> {
  if (name === 'escape') return Option.some(stay(closeDialog(state)));
  if (name === 'tab') {
    const focus = dialog.focus === 'confirm' ? 'cancel' : 'confirm';
    return Option.some(stay(setDialog(state, { ...dialog, focus })));
  }
  if (isEnter(name)) {
    return Option.some(dialog.focus === 'cancel' ? stay(closeDialog(state)) : confirm());
  }
  return Option.none();
}

function submitTitle(state: AppState, dialog: TitleDialog, ctx: ReducerContext): Step {
  return Result.match(validateTitle(dialog.input), {
    onFailure: (error) => stay(setDialog(state, { ...dialog, error: Option.some(error) })),
    onSuccess: (title) => {
      const { root } = state.project;
      const changed =
        dialog._tag === 'NewTask'
          ? addChild(root, getCurrentParent(state).id, newNode(title, ctx.newId(), ctx.now()))
          : Option.match(getSelectedNode(state), {
              onNone: () => root,
              onSome: (selected) => editTitle(root, selected.id, title),
            });
      const [next, save] = changeTree(closeDialog(state), changed);
      return withFeedback(next, dialog._tag === 'NewTask' ? 'Created task' : 'Updated', [save]);
    },
  });
}

function onTitleKey(
  state: AppState,
  dialog: TitleDialog,
  key: KeyPress,
  ctx: ReducerContext
): Step {
  const name = keyName(key);
  return onConfirmKey(state, dialog, name, () => submitTitle(state, dialog, ctx)).pipe(
    Option.getOrElse(() => {
      let { input } = dialog;
      if (isErase(name)) input = eraseLastCharacter(input);
      else if (!key.ctrl && !key.meta) input = typeIntoField(input, key.sequence);
      return stay(setDialog(state, { ...dialog, input, error: Option.none() }));
    })
  );
}

function deleteSelected(state: AppState): Step {
  const closed = closeDialog(state);
  const removed = Option.flatMap(getSelectedNode(state), (selected) =>
    removeNode(state.project.root, selected.id)
  );
  return Option.match(removed, {
    onNone: () => withFeedback(closed, 'Deleted'),
    onSome: (root) => {
      const [next, save] = changeTree(closed, root);
      return withFeedback(selectNearest(next, getSelectedIndex(state)), 'Deleted', [save]);
    },
  });
}

/** Moves a picker's highlight on up and down (and j and k in the move picker). */
function stepPicker(
  state: AppState,
  dialog: PickerDialog,
  length: number,
  name: string
): Option.Option<Step> {
  const up = name === 'up' || (dialog._tag === 'MoveTask' && name === 'k');
  const down = name === 'down' || (dialog._tag === 'MoveTask' && name === 'j');
  if (!up && !down) return Option.none();
  const index = up
    ? Math.max(dialog.index - 1, 0)
    : Math.min(dialog.index + 1, Math.max(length - 1, 0));
  return Option.some(stay(setDialog(state, { ...dialog, index })));
}

function onMoveKey(state: AppState, dialog: MoveDialog, key: KeyPress): Step {
  const name = keyName(key);
  if (name === 'escape') return stay(closeDialog(state));
  const stepped = stepPicker(state, dialog, dialog.targets.length, name);
  if (Option.isSome(stepped)) return stepped.value;
  if (!isEnter(name)) return stay(state);

  const moved = Arr.get(dialog.targets, dialog.index).pipe(
    Option.flatMap((target) => moveNode(state.project.root, dialog.nodeId, target.nodeId))
  );
  return Option.match(moved, {
    onNone: () => withFeedback(state, 'Move failed'),
    onSome: (root) => {
      const [next, save] = changeTree(closeDialog(state), root);
      return withFeedback(navigateToNode(next, dialog.nodeId), 'Moved', [save]);
    },
  });
}

function refreshSearch(state: AppState, dialog: SearchDialog, query: string): Step {
  const results = searchNodes(state.project.root, query).map((choice) => toTaskChoice(choice));
  const index = Math.min(dialog.index, Math.max(results.length - 1, 0));
  return stay(setDialog(state, { ...dialog, query, results, index }));
}

function onSearchKey(state: AppState, dialog: SearchDialog, key: KeyPress): Step {
  const name = keyName(key);
  if (name === 'escape') return stay(closeDialog(state));
  const stepped = stepPicker(state, dialog, dialog.results.length, name);
  if (Option.isSome(stepped)) return stepped.value;
  if (isEnter(name)) {
    return Option.match(Arr.get(dialog.results, dialog.index), {
      onNone: () => stay(state),
      onSome: (result) => stay(closeDialog(navigateToNode(state, result.nodeId))),
    });
  }
  if (isErase(name)) return refreshSearch(state, dialog, eraseLastCharacter(dialog.query));
  if (key.ctrl || key.meta) return refreshSearch(state, dialog, dialog.query);
  return refreshSearch(state, dialog, typeIntoField(dialog.query, key.sequence));
}

function onDialogKey(state: AppState, dialog: Dialog, key: KeyPress, ctx: ReducerContext): Step {
  switch (dialog._tag) {
    case 'Help':
      return stay(closeDialog(state));
    case 'MoveTask':
      return onMoveKey(state, dialog, key);
    case 'Search':
      return onSearchKey(state, dialog, key);
    case 'DeleteTask':
      return onConfirmKey(state, dialog, keyName(key), () => deleteSelected(state)).pipe(
        Option.getOrElse(() => stay(state))
      );
    case 'NewTask':
    case 'EditTask':
      return onTitleKey(state, dialog, key, ctx);
  }
}

function onPaste(state: AppState, text: string): Step {
  // Like a terminal, a paste keeps its text and drops control characters, such as escape codes.
  const flat = text.replaceAll(/\s+/gu, ' ').replaceAll(/\p{Cc}/gu, '');
  return Option.match(state.dialog, {
    onNone: () => stay(state),
    onSome: (dialog) => {
      switch (dialog._tag) {
        case 'NewTask':
        case 'EditTask':
          return stay(
            setDialog(state, {
              ...dialog,
              input: typeIntoField(dialog.input, flat),
              error: Option.none(),
            })
          );
        case 'Search':
          return refreshSearch(state, dialog, typeIntoField(dialog.query, flat));
        case 'DeleteTask':
        case 'Help':
        case 'MoveTask':
          return stay(state);
      }
    },
  });
}

function reduceMessage(state: AppState, message: Message, ctx: ReducerContext): Step {
  switch (message._tag) {
    case 'Key':
      return Option.match(state.dialog, {
        onNone: () => onBrowseKey(state, message.key, ctx),
        onSome: (dialog) => onDialogKey(state, dialog, message.key, ctx),
      });
    case 'Paste':
      return onPaste(state, message.text);
    case 'Resized':
      return stay(state);
    case 'Copied':
      return withFeedback(state, message.ok ? 'Copied' : 'Copy failed');
    case 'SaveFailed':
      return withFeedback(state, 'Failed to save');
    case 'SaveConflict':
      return withFeedback(
        state,
        'Not saved: the project changed outside this screen. Quit and reopen it.'
      );
    case 'ViewSaveFailed':
      return withFeedback(state, 'Failed to save the view');
    case 'FeedbackExpired':
      return stay({ ...state, feedback: Option.none() });
  }
}

/** The screen's whole behavior: one message in, the next state and its actions out. */
export function reduce(state: AppState, message: Message, ctx: ReducerContext): Step {
  const [next, actions] = reduceMessage(state, message, ctx);
  return [ensureValidSelection(next), actions];
}
