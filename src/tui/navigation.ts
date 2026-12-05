import { Array as Arr, Option, Order, Result } from 'effect';
import { findNode, getNodePath } from '../data/nodes';
import type { Node } from '../data/schema';
import type { AppState } from './state';

/** The new state, or the feedback to show when the move is not possible. */
export type NavigationResult = Result.Result<AppState, string>;

/** Open tasks first, then tasks with more subtasks, then oldest first. */
const taskOrder: Order.Order<Node> = Order.combineAll([
  Order.mapInput(Order.Boolean, (node: Node) => node.status === 'done'),
  Order.mapInput(Order.flip(Order.Number), (node: Node) => node.children.length),
  Order.mapInput(Order.String, (node: Node) => node.created_at),
]);

/** The task whose subtasks are on screen: the last task entered, or the root. */
export function getCurrentParent(state: AppState): Node {
  const { root } = state.project;
  return Option.fromUndefinedOr(state.path.at(-1)).pipe(
    Option.flatMap((id) => findNode(root, id)),
    Option.getOrElse(() => root)
  );
}

export function getCurrentList(state: AppState): ReadonlyArray<Node> {
  return Arr.sort(getCurrentParent(state).children, taskOrder);
}

/** The selected task's position in the current list; 0 when nothing valid is selected. */
export function getSelectedIndex(state: AppState): number {
  const index = getCurrentList(state).findIndex((node) =>
    Option.contains(state.selectedNodeId, node.id)
  );
  return Math.max(index, 0);
}

export function getSelectedNode(state: AppState): Option.Option<Node> {
  return Arr.get(getCurrentList(state), getSelectedIndex(state));
}

/** The tasks entered so far, for the breadcrumb. */
export function getBreadcrumbPath(state: AppState): ReadonlyArray<Node> {
  return Arr.getSomes(state.path.map((id) => findNode(state.project.root, id)));
}

function selectAt(state: AppState, index: number): AppState {
  return {
    ...state,
    selectedNodeId: Arr.get(getCurrentList(state), index).pipe(Option.map((node) => node.id)),
  };
}

/** Keeps the selection on an existing task after the tree changes. */
export function ensureValidSelection(state: AppState): AppState {
  return selectAt(state, getSelectedIndex(state));
}

export function moveUp(state: AppState): NavigationResult {
  if (getCurrentList(state).length === 0) return Result.fail('List is empty');
  const index = getSelectedIndex(state);
  if (index === 0) return Result.fail('At top');
  return Result.succeed(selectAt(state, index - 1));
}

export function moveDown(state: AppState): NavigationResult {
  const { length } = getCurrentList(state);
  if (length === 0) return Result.fail('List is empty');
  const index = getSelectedIndex(state);
  if (index >= length - 1) return Result.fail('At bottom');
  return Result.succeed(selectAt(state, index + 1));
}

export function diveIn(state: AppState): NavigationResult {
  return Option.match(getSelectedNode(state), {
    onNone: () => Result.fail('Nothing selected'),
    onSome: (selected) =>
      Result.succeed(selectAt({ ...state, path: [...state.path, selected.id] }, 0)),
  });
}

/** Goes up one level and selects the task just left. */
export function goBack(state: AppState): NavigationResult {
  const leftId = state.path.at(-1);
  if (leftId === undefined) return Result.fail('At top level');
  return Result.succeed({
    ...state,
    path: state.path.slice(0, -1),
    selectedNodeId: Option.some(leftId),
  });
}

/** Shows the list that holds `nodeId`, with `nodeId` selected. */
export function navigateToNode(state: AppState, nodeId: string): AppState {
  return Option.match(getNodePath(state.project.root, nodeId), {
    onNone: () => state,
    onSome: (path) => ({
      ...state,
      path: path.slice(1, -1).map((node) => node.id),
      selectedNodeId: Option.some(nodeId),
    }),
  });
}

/** Selects the task at `index`, or the last task when the list got shorter. */
export function selectNearest(state: AppState, index: number): AppState {
  return selectAt(state, Math.min(index, getCurrentList(state).length - 1));
}
