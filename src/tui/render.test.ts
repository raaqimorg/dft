import { describe, expect, test } from 'bun:test';
import { Option } from 'effect';
import type { Node } from '../data/schema';
import { project, task } from '../test-layers';
import { ensureValidSelection } from './navigation';
import {
  describeDialog,
  formatBreadcrumb,
  formatList,
  formatTaskLine,
  formatZen,
  KEY_BINDINGS,
  toTaskChoice,
} from './render';
import { type AppState, createAppState, Dialog } from './state';

function stateWith(children: ReadonlyArray<Node>): AppState {
  return ensureValidSelection(createAppState(project(children), 'zen'));
}

describe('formatTaskLine', () => {
  test('shows how many tasks are under it', () => {
    expect(formatTaskLine(task('Ship', [task('a', [task('b')])]), 80)).toBe('Ship [2]');
  });

  test('marks a finished task', () => {
    expect(formatTaskLine(task('Ship', [], 'done'), 80)).toBe('Ship (done)');
  });

  test('marks a finished task that still has open subtasks', () => {
    expect(formatTaskLine(task('Ship', [task('a')], 'done'), 80)).toBe('Ship [1] (done, partial)');
  });

  test('shortens a long title', () => {
    expect(formatTaskLine(task('abcdefghij'), 8)).toBe('abcde...');
  });
});

describe('formatBreadcrumb', () => {
  test('shows the project name at the top level', () => {
    expect(formatBreadcrumb(stateWith([]), 80)).toBe('plan');
  });

  test('shows the tasks entered', () => {
    const state = { ...stateWith([task('Ship', [task('Docs')])]), path: ['Ship', 'Docs'] };
    expect(formatBreadcrumb(state, 80)).toBe('Ship > Docs');
  });

  test('drops the first tasks when the path is too wide', () => {
    const state = {
      ...stateWith([task('aaaaaaaaaa', [task('bbbbbbbbbb', [task('cccccccccc')])])]),
      path: ['aaaaaaaaaa', 'bbbbbbbbbb', 'cccccccccc'],
    };
    expect(formatBreadcrumb(state, 32)).toBe('... > bbbbbbbbbb > cccccccccc');
    expect(formatBreadcrumb(state, 30)).toBe('... > cccccccccc');
  });
});

describe('formatZen', () => {
  test('shows only the selected task', () => {
    expect(formatZen(stateWith([task('a'), task('b')]), 80)).toBe('> a');
  });

  test('tells the user how to start an empty list', () => {
    expect(formatZen(stateWith([]), 80)).toBe("No tasks. Press 'n' to create one.");
  });
});

describe('formatList', () => {
  test('marks the selected task', () => {
    expect(formatList(stateWith([task('a'), task('b')]), 80, 10)).toBe('> a\n  b');
  });

  test('scrolls so the selection stays visible and counts the rest', () => {
    const tasks = ['a', 'b', 'c', 'd'].map((id) => task(id));
    expect(formatList(stateWith(tasks), 80, 2)).toBe('> a\n  b\n  +2 more');
    const atC = { ...stateWith(tasks), selectedNodeId: Option.some('c') };
    expect(formatList(atC, 80, 2)).toBe('  b\n> c\n  +1 more');
  });

  test('tells the user how to start an empty list', () => {
    expect(formatList(stateWith([]), 80, 10)).toBe("No tasks. Press 'n' to create one.");
  });
});

describe('toTaskChoice', () => {
  test('names the root "Top level"', () => {
    const root = task('root');
    expect(toTaskChoice({ node: root, path: [root] }).title).toBe('Top level');
  });

  test('lists only the tasks above the choice', () => {
    const child = task('Docs');
    const parent = task('Ship', [child]);
    const root = task('root', [parent]);
    expect(toTaskChoice({ node: child, path: [root, parent, child] }).pathTitles).toEqual(['Ship']);
  });
});

describe('describeDialog', () => {
  const state = stateWith([task('Ship', [task('a'), task('b')])]);

  test('shows a placeholder, the error, and the focused button in a title dialog', () => {
    const view = describeDialog(
      state,
      Dialog.NewTask({ input: '', error: Option.some('Too long'), focus: 'cancel' }),
      50
    );
    expect(view.title).toBe('New Task');
    expect(view.body).toContain('Title: (type here)');
    expect(view.body).toContain('Too long');
    expect(view.body).toContain(' Create  [Cancel]');
  });

  test('names the edit dialog and its Save button', () => {
    const view = describeDialog(
      state,
      Dialog.EditTask({ input: 'Ship', error: Option.none(), focus: 'confirm' }),
      50
    );
    expect(view.title).toBe('Edit Task');
    expect(view.body).toContain('[Save]  Cancel');
  });

  test('counts the subtasks a delete removes', () => {
    const view = describeDialog(state, Dialog.DeleteTask({ focus: 'confirm' }), 50);
    expect(view.body).toContain('"Ship"');
    expect(view.body).toContain('This deletes it and 2 subtasks.');
  });

  test('lists every key in the help', () => {
    const view = describeDialog(state, Dialog.Help(), 50);
    for (const [, action] of KEY_BINDINGS) expect(view.body).toContain(action);
  });

  test('marks the highlighted choice in the move and search pickers', () => {
    const targets = [
      { nodeId: 'root', title: 'Top level', pathTitles: [] },
      { nodeId: 'b', title: 'b', pathTitles: ['Ship'] },
    ];
    expect(
      describeDialog(state, Dialog.MoveTask({ nodeId: 'a', targets, index: 1 }), 50).body
    ).toContain('> b (Ship)');
    const search = describeDialog(
      state,
      Dialog.Search({ query: 'b', results: targets, index: 0 }),
      50
    );
    expect(search.body).toContain('Search: b');
    expect(search.body).toContain('> Top level');
  });

  test('says when a search has no matches', () => {
    const view = describeDialog(state, Dialog.Search({ query: 'zzz', results: [], index: 0 }), 50);
    expect(view.body).toContain('No matches.');
  });
});
