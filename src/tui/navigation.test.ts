import { describe, expect, test } from 'bun:test';
import { Option, Result } from 'effect';
import type { Node } from '../data/schema';
import { project, task } from '../test-layers';
import {
  diveIn,
  ensureValidSelection,
  getBreadcrumbPath,
  getCurrentList,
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
import { type AppState, createAppState } from './state';

function stateWith(children: ReadonlyArray<Node>): AppState {
  return ensureValidSelection(createAppState(project(children), 'zen'));
}

function selectedId(state: AppState): string | undefined {
  return Option.getOrUndefined(Option.map(getSelectedNode(state), (node) => node.id));
}

/** The state a successful move leads to; fails the test otherwise. */
function moved(result: NavigationResult): AppState {
  if (Result.isFailure(result)) throw new Error(`expected a move, got "${result.failure}"`);
  return result.success;
}

describe('selection', () => {
  test('starts on the first task', () => {
    expect(selectedId(stateWith([task('a'), task('b')]))).toBe('a');
  });

  test('is empty when there are no tasks', () => {
    expect(Option.isNone(getSelectedNode(stateWith([])))).toBe(true);
    expect(getSelectedIndex(stateWith([]))).toBe(0);
  });

  test('moves down and up between tasks', () => {
    const down = moved(moveDown(stateWith([task('a'), task('b')])));
    expect(selectedId(down)).toBe('b');
    expect(selectedId(moved(moveUp(down)))).toBe('a');
  });

  test('never changes the state it was given', () => {
    const state = stateWith([task('a'), task('b')]);
    moveDown(state);
    expect(selectedId(state)).toBe('a');
  });

  test('reports the edges of the list', () => {
    const state = stateWith([task('a')]);
    expect(moveUp(state)).toEqual(Result.fail('At top'));
    expect(moveDown(state)).toEqual(Result.fail('At bottom'));
  });

  test('reports an empty list', () => {
    expect(moveUp(stateWith([]))).toEqual(Result.fail('List is empty'));
    expect(moveDown(stateWith([]))).toEqual(Result.fail('List is empty'));
  });

  test('falls back to the first task when the selected one is gone', () => {
    const state = { ...stateWith([task('a'), task('b')]), selectedNodeId: Option.some('gone') };
    expect(selectedId(ensureValidSelection(state))).toBe('a');
  });
});

describe('levels', () => {
  test('diving in opens the subtasks and selects the first', () => {
    // b sorts first: it has a subtask and a has none.
    const inside = moved(diveIn(stateWith([task('a'), task('b', [task('b1')])])));
    expect(inside.path).toEqual(['b']);
    expect(getCurrentParent(inside).id).toBe('b');
    expect(selectedId(inside)).toBe('b1');
  });

  test('diving into nothing reports it', () => {
    expect(diveIn(stateWith([]))).toEqual(Result.fail('Nothing selected'));
  });

  test('going back selects the task just left', () => {
    const inside = moved(diveIn(stateWith([task('a', [task('a1')]), task('b')])));
    const back = moved(goBack(inside));
    expect(back.path).toEqual([]);
    expect(selectedId(back)).toBe('a');
  });

  test('going back from the top level reports it', () => {
    expect(goBack(stateWith([task('a')]))).toEqual(Result.fail('At top level'));
  });

  test('navigating to a nested task opens its list', () => {
    const state = navigateToNode(stateWith([task('a', [task('a1', [task('a1x')])])]), 'a1x');
    expect(state.path).toEqual(['a', 'a1']);
    expect(selectedId(state)).toBe('a1x');
    expect(getBreadcrumbPath(state).map((node) => node.id)).toEqual(['a', 'a1']);
  });

  test('navigating to a missing task changes nothing', () => {
    const state = stateWith([task('a')]);
    expect(navigateToNode(state, 'nope')).toBe(state);
  });

  test('shows the top level when a task on the path is gone', () => {
    const state = { ...stateWith([task('a')]), path: ['gone'] };
    expect(getCurrentParent(state).id).toBe('root');
  });
});

describe('order', () => {
  test('puts finished tasks last', () => {
    const state = stateWith([
      task('done1', [], 'done'),
      task('open1'),
      task('open2'),
      task('done2', [], 'done'),
    ]);
    expect(getCurrentList(state).map((node) => node.id)).toEqual([
      'open1',
      'open2',
      'done1',
      'done2',
    ]);
  });

  test('puts open tasks with more subtasks first', () => {
    const state = stateWith([task('small', [task('x')]), task('big', [task('y'), task('z')])]);
    expect(getCurrentList(state)[0]?.id).toBe('big');
  });

  test('puts older tasks first otherwise', () => {
    const older = { ...task('older'), created_at: '2025-01-01' };
    const newer = { ...task('newer'), created_at: '2026-01-01' };
    expect(getCurrentList(stateWith([newer, older])).map((node) => node.id)).toEqual([
      'older',
      'newer',
    ]);
  });
});

/** The state with top-level task `id` removed. */
const without = (state: AppState, id: string): AppState => ({
  ...state,
  project: {
    ...state.project,
    root: {
      ...state.project.root,
      children: state.project.root.children.filter((node) => node.id !== id),
    },
  },
});

describe('selectNearest', () => {
  test('keeps the position after the selected task is removed', () => {
    const state = moved(moveDown(stateWith([task('a'), task('b'), task('c')])));
    expect(selectedId(selectNearest(without(state, 'b'), 1))).toBe('c');
  });

  test('falls back to the last task when the end was removed', () => {
    const state = moved(moveDown(stateWith([task('a'), task('b')])));
    expect(selectedId(selectNearest(without(state, 'b'), 1))).toBe('a');
  });
});
