import { Data, Option } from 'effect';
import type { Project, ViewMode } from '../data/schema';

/** A tagged-enum variant that carries only its tag. Effect's `Data.TaggedEnum` spells it `{}`. */
// oxlint-disable-next-line typescript/ban-types, typescript/no-empty-object-type -- see above
type NoFields = {};

/** A task offered in a picker, with the titles of the tasks above it. */
export type TaskChoice = {
  readonly nodeId: string;
  readonly title: string;
  readonly pathTitles: ReadonlyArray<string>;
};

/** Which button a confirm dialog has focused. */
export type DialogFocus = 'confirm' | 'cancel';

type TitleFields = {
  readonly input: string;
  readonly error: Option.Option<string>;
  readonly focus: DialogFocus;
};

export type Dialog = Data.TaggedEnum<{
  NewTask: TitleFields;
  EditTask: TitleFields;
  DeleteTask: { readonly focus: DialogFocus };
  Help: NoFields;
  MoveTask: {
    readonly nodeId: string;
    readonly targets: ReadonlyArray<TaskChoice>;
    readonly index: number;
  };
  Search: {
    readonly query: string;
    readonly results: ReadonlyArray<TaskChoice>;
    readonly index: number;
  };
}>;
export const Dialog = Data.taggedEnum<Dialog>();

export type TitleDialog = Extract<Dialog, { readonly _tag: 'NewTask' | 'EditTask' }>;
export type ConfirmDialog = Extract<Dialog, { readonly focus: DialogFocus }>;
export type MoveDialog = Extract<Dialog, { readonly _tag: 'MoveTask' }>;
export type SearchDialog = Extract<Dialog, { readonly _tag: 'Search' }>;
export type PickerDialog = MoveDialog | SearchDialog;

export type AppState = {
  readonly project: Project;
  /** Ids of the tasks entered so far, from the top level down. Empty at the top level. */
  readonly path: ReadonlyArray<string>;
  readonly selectedNodeId: Option.Option<string>;
  readonly viewMode: ViewMode;
  readonly dialog: Option.Option<Dialog>;
  readonly feedback: Option.Option<string>;
};

export function createAppState(project: Project, viewMode: ViewMode): AppState {
  return {
    project,
    path: [],
    selectedNodeId: Option.none(),
    viewMode,
    dialog: Option.none(),
    feedback: Option.none(),
  };
}

/** A key press, as opentui reports it. */
export type KeyPress = {
  readonly name: string;
  readonly sequence: string;
  readonly ctrl: boolean;
  readonly meta: boolean;
  readonly super: boolean;
};

/** What the screen tells the update function: input, and the results of earlier actions. */
export type Message = Data.TaggedEnum<{
  Key: { readonly key: KeyPress };
  Paste: { readonly text: string };
  Resized: NoFields;
  Copied: { readonly ok: boolean };
  SaveFailed: NoFields;
  /** The project file changed or vanished since the screen last read or wrote it. */
  SaveConflict: NoFields;
  ViewSaveFailed: NoFields;
  FeedbackExpired: NoFields;
}>;
export const Message = Data.taggedEnum<Message>();

/** What the update function asks the screen to do. */
export type Action = Data.TaggedEnum<{
  Save: { readonly project: Project };
  SaveViewMode: { readonly viewMode: ViewMode };
  Copy: { readonly text: string };
  /** Clears the feedback line after a short delay, restarting the delay if one is running. */
  ExpireFeedback: NoFields;
  Quit: NoFields;
}>;
export const Action = Data.taggedEnum<Action>();
