import { describe, expect, test } from 'bun:test';
import { Option } from 'effect';
import { findNode } from '../data/nodes';
import { MAX_DEPTH, type Node } from '../data/schema';
import { project, task } from '../test-layers';
import { getCurrentList, getSelectedNode } from './navigation';
import { keyName, type ReducerContext, reduce, type Step } from './reducer';
import {
  Action,
  type AppState,
  createAppState,
  type Dialog,
  type KeyPress,
  Message,
} from './state';

const NOW = '2026-03-03T00:00:00.000Z';

function makeContext(): ReducerContext {
  let next = 0;
  return {
    newId: () => {
      next += 1;
      return `new-${next}`;
    },
    now: () => NOW,
  };
}

function key(name: string, modifiers: Partial<KeyPress> = {}): KeyPress {
  return {
    name,
    sequence: name.length === 1 ? name : '',
    ctrl: false,
    meta: false,
    super: false,
    ...modifiers,
  };
}

/** A typed character, as opentui reports it: no name for symbols, the character as the sequence. */
function typed(text: string): KeyPress {
  return {
    name: /^[a-z]$/u.test(text) ? text : '',
    sequence: text,
    ctrl: false,
    meta: false,
    super: false,
  };
}

const ctx = makeContext();

function start(children: ReadonlyArray<Node>): AppState {
  return reduce(createAppState(project(children), 'zen'), Message.Resized(), ctx)[0];
}

/** Sends each message in turn and returns the last state and every action. */
function send(state: AppState, ...messages: ReadonlyArray<Message>): Step {
  return messages.reduce<Step>(
    ([current, actions], message) => {
      const [next, more] = reduce(current, message, ctx);
      return [next, [...actions, ...more]];
    },
    [state, []]
  );
}

function press(state: AppState, ...names: ReadonlyArray<string>): Step {
  return send(state, ...names.map((name) => Message.Key({ key: key(name) })));
}

function typeText(state: AppState, text: string): Step {
  return send(
    state,
    ...Array.from(new Intl.Segmenter().segment(text), ({ segment }) => segment).map((character) =>
      Message.Key({ key: typed(character) })
    )
  );
}

function selected(state: AppState): string | undefined {
  return Option.getOrUndefined(Option.map(getSelectedNode(state), (node) => node.title));
}

function feedback(state: AppState): string | undefined {
  return Option.getOrUndefined(state.feedback);
}

function dialog(state: AppState): Dialog | undefined {
  return Option.getOrUndefined(state.dialog);
}

function nodeById(state: AppState, id: string): Node | undefined {
  return Option.getOrUndefined(findNode(state.project.root, id));
}

function tags(actions: ReadonlyArray<Action>): ReadonlyArray<string> {
  return actions.map((action) => action._tag);
}

/** The project in the last Save action. */
function lastSaved(actions: ReadonlyArray<Action>) {
  const saves = actions.filter((action) => action._tag === 'Save');
  return saves.at(-1)?.project;
}

describe('keyName', () => {
  test('lowercases named keys and falls back to the sequence', () => {
    expect(keyName(key('Up'))).toBe('up');
    expect(keyName(typed('?'))).toBe('?');
  });
});

describe('browsing', () => {
  const tasks = [task('a'), task('b', [task('b1')])];

  test('moves with arrows and with j and k', () => {
    const state = start(tasks);
    expect(selected(state)).toBe('b');
    expect(selected(press(state, 'down')[0])).toBe('a');
    expect(selected(press(state, 'j', 'k')[0])).toBe('b');
  });

  test('shows feedback at the edges and asks to clear it later', () => {
    const [state, actions] = press(start(tasks), 'up');
    expect(feedback(state)).toBe('At top');
    expect(tags(actions)).toEqual(['ExpireFeedback']);
  });

  test('dives in with right, l, Enter, and Space, and goes back with left and h', () => {
    for (const into of ['right', 'l', 'return', 'enter', 'space']) {
      const [inside] = press(start(tasks), into);
      expect(inside.path).toEqual(['b']);
      expect(selected(inside)).toBe('b1');
    }
    for (const out of ['left', 'h']) {
      const [back] = press(start(tasks), 'l', out);
      expect(back.path).toEqual([]);
      expect(selected(back)).toBe('b');
    }
  });

  test('ignores keys it does not know', () => {
    const state = start(tasks);
    expect(press(state, 'z')).toEqual([state, []]);
  });

  test('says when nothing is selected', () => {
    for (const name of ['e', 'd', 'x', 'v']) {
      expect(feedback(press(start([]), name)[0])).toBe('Nothing selected');
    }
  });

  test('quits with q', () => {
    expect(tags(press(start(tasks), 'q')[1])).toEqual(['Quit']);
  });

  test('switches the view and saves it', () => {
    const [list, actions] = press(start(tasks), 'm');
    expect(list.viewMode).toBe('list');
    expect(feedback(list)).toBe('List view');
    expect(actions).toContainEqual(Action.SaveViewMode({ viewMode: 'list' }));
    expect(feedback(press(list, 'm')[0])).toBe('Zen view');
  });

  test('copies the selected title with Cmd+C', () => {
    const [, actions] = send(start(tasks), Message.Key({ key: key('c', { meta: true }) }));
    expect(actions).toEqual([Action.Copy({ text: 'b' })]);
    const [, superActions] = send(start(tasks), Message.Key({ key: key('c', { super: true }) }));
    expect(superActions).toEqual([Action.Copy({ text: 'b' })]);
  });

  test('copies nothing when nothing is selected', () => {
    expect(send(start([]), Message.Key({ key: key('c', { meta: true }) }))[1]).toEqual([]);
  });

  test('opens help with ? and closes it with any key', () => {
    const [help] = send(start(tasks), Message.Key({ key: typed('?') }));
    expect(dialog(help)?._tag).toBe('Help');
    expect(dialog(press(help, 'z')[0])).toBeUndefined();
  });
});

describe('marking done', () => {
  test('marks the task and its subtasks done and saves', () => {
    const [state, actions] = press(start([task('b', [task('b1')])]), 'd');
    expect(nodeById(state, 'b')?.status).toBe('done');
    expect(nodeById(state, 'b1')?.completed_at).toBe(NOW);
    expect(feedback(state)).toBe('Done');
    expect(lastSaved(actions)?.root).toBe(state.project.root);
  });

  test('reopens a finished task', () => {
    const [state] = press(start([task('a', [], 'done')]), 'd');
    expect(nodeById(state, 'a')?.status).toBe('open');
    expect(feedback(state)).toBe('Marked open');
  });
});

describe('new task', () => {
  test('adds a task under the current level', () => {
    let [state] = press(start([task('a', [task('a1')])]), 'l', 'n');
    [state] = typeText(state, 'Write docs');
    const [done, actions] = press(state, 'return');
    expect(dialog(done)).toBeUndefined();
    expect(feedback(done)).toBe('Created task');
    const created = getCurrentList(done).find((child) => child.title === 'Write docs');
    expect(created).toMatchObject({ status: 'open', created_at: NOW, children: [] });
    expect(created?.id).toStartWith('new-');
    expect(nodeById(done, 'a')?.children.map((child) => child.title)).toEqual(['a1', 'Write docs']);
    expect(tags(actions)).toEqual(['Save', 'ExpireFeedback']);
  });

  test('keeps capitals, Arabic, and punctuation as typed', () => {
    let [state] = press(start([]), 'n');
    [state] = typeText(state, 'Plan: مرحبا?');
    const [done] = press(state, 'enter');
    expect(getCurrentList(done)[0]?.title).toBe('Plan: مرحبا?');
  });

  test('erases the last character with Backspace', () => {
    let [state] = press(start([]), 'n');
    [state] = typeText(state, 'ab');
    [state] = press(state, 'backspace');
    expect(dialog(state)).toMatchObject({ input: 'a' });
  });

  test('ignores keys typed with Ctrl or Meta', () => {
    const [state] = press(start([]), 'n');
    const [next] = send(state, Message.Key({ key: { ...typed('x'), ctrl: true } }));
    expect(dialog(next)).toMatchObject({ input: '' });
  });

  test('shows the validation error and keeps the dialog open', () => {
    const [state] = press(start([]), 'n', 'return');
    expect(dialog(state)).toMatchObject({
      _tag: 'NewTask',
      error: Option.some('Title cannot be empty or contain only whitespace.'),
    });
  });

  test('clears the error when the user types again', () => {
    let [state] = press(start([]), 'n', 'return');
    [state] = typeText(state, 'x');
    expect(dialog(state)).toMatchObject({ error: Option.none() });
  });

  test('cancels with Esc, or with Enter on Cancel', () => {
    expect(dialog(press(start([]), 'n', 'escape')[0])).toBeUndefined();
    const [focused] = press(start([]), 'n', 'tab');
    expect(dialog(focused)).toMatchObject({ focus: 'cancel' });
    const [cancelled, actions] = press(focused, 'return');
    expect(dialog(cancelled)).toBeUndefined();
    expect(actions).toEqual([]);
    expect(dialog(press(focused, 'tab')[0])).toMatchObject({ focus: 'confirm' });
  });
});

describe('editing', () => {
  test('starts from the current title and saves the new one', () => {
    let [state] = press(start([task('a')]), 'e');
    expect(dialog(state)).toMatchObject({ _tag: 'EditTask', input: 'a' });
    [state] = typeText(state, 'bc');
    const [done, actions] = press(state, 'return');
    expect(nodeById(done, 'a')?.title).toBe('abc');
    expect(feedback(done)).toBe('Updated');
    expect(tags(actions)).toContain('Save');
  });
});

describe('deleting', () => {
  test('asks first, then removes the task and selects its neighbor', () => {
    const [asking] = press(start([task('a'), task('b'), task('c')]), 'j', 'x');
    expect(dialog(asking)?._tag).toBe('DeleteTask');
    const [done, actions] = press(asking, 'return');
    expect(nodeById(done, 'b')).toBeUndefined();
    expect(selected(done)).toBe('c');
    expect(feedback(done)).toBe('Deleted');
    expect(tags(actions)).toContain('Save');
  });

  test('keeps the task when cancelled', () => {
    const [state] = press(start([task('a')]), 'x', 'tab', 'return');
    expect(nodeById(state, 'a')).toBeDefined();
  });

  test('ignores other keys while asking', () => {
    const [asking] = press(start([task('a')]), 'x');
    expect(press(asking, 'z')[0]).toEqual(asking);
  });
});

describe('moving', () => {
  const tasks = [task('a', [task('a1')]), task('b')];

  test('offers every valid target and moves under the chosen one', () => {
    let [state] = press(start(tasks), 'j', 'v');
    const move = dialog(state);
    expect(move?._tag === 'MoveTask' && move.targets.map((target) => target.title)).toEqual([
      'Top level',
      'a',
      'a1',
    ]);
    [state] = press(state, 'down', 'j', 'k');
    const [done, actions] = press(state, 'return');
    expect(nodeById(done, 'a')?.children.map((child) => child.id)).toEqual(['a1', 'b']);
    expect(done.path).toEqual(['a']);
    expect(selected(done)).toBe('b');
    expect(feedback(done)).toBe('Moved');
    expect(tags(actions)).toContain('Save');
  });

  test('stays on the first and last target', () => {
    const [state] = press(start(tasks), 'j', 'v', 'up', 'down', 'down', 'down', 'down');
    expect(dialog(state)).toMatchObject({ index: 2 });
  });

  test('says when the move fails and keeps the dialog open', () => {
    const [state] = press(start(tasks), 'j', 'v');
    const move = dialog(state);
    if (move?._tag !== 'MoveTask') throw new Error('expected the move dialog');
    const broken = { ...state, dialog: Option.some({ ...move, nodeId: 'gone' }) };
    const [failed] = press(broken, 'return');
    expect(feedback(failed)).toBe('Move failed');
    expect(dialog(failed)?._tag).toBe('MoveTask');
  });

  test('closes with Esc and ignores other keys', () => {
    const [state] = press(start(tasks), 'v');
    expect(press(state, 'z')[0]).toEqual(state);
    expect(dialog(press(state, 'escape')[0])).toBeUndefined();
  });
});

describe('searching', () => {
  const tasks = [task('Write docs', [task('Docs index')]), task('Ship')];

  test('finds tasks as the user types and goes to the chosen one', () => {
    let [state] = send(start(tasks), Message.Key({ key: typed('/') }));
    [state] = typeText(state, 'doc');
    const search = dialog(state);
    expect(search?._tag === 'Search' && search.results.map((result) => result.title)).toEqual([
      'Write docs',
      'Docs index',
    ]);
    [state] = press(state, 'down');
    const [done] = press(state, 'return');
    expect(dialog(done)).toBeUndefined();
    expect(done.path).toEqual(['Write docs']);
    expect(selected(done)).toBe('Docs index');
  });

  test('types j and k into the query instead of moving', () => {
    const [state] = press(start(tasks), 'f', 'j', 'k');
    expect(dialog(state)).toMatchObject({ query: 'jk', index: 0 });
  });

  test('erases with Backspace and keeps the highlight in range', () => {
    let [state] = press(start(tasks), 'f');
    [state] = typeText(state, 'docs');
    [state] = press(state, 'down', 'backspace');
    expect(dialog(state)).toMatchObject({ query: 'doc', index: 1 });
    [state] = typeText(state, 'x');
    expect(dialog(state)).toMatchObject({ results: [], index: 0 });
  });

  test('does nothing on Enter without results, and closes with Esc', () => {
    const [state] = press(start(tasks), 'f');
    expect(dialog(press(state, 'return')[0])?._tag).toBe('Search');
    expect(dialog(press(state, 'escape')[0])).toBeUndefined();
  });

  test('ignores keys typed with Ctrl', () => {
    const [state] = press(start(tasks), 'f');
    const [next] = send(state, Message.Key({ key: { ...typed('d'), ctrl: true } }));
    expect(dialog(next)).toMatchObject({ query: '' });
  });
});

describe('pasting', () => {
  test('pastes into a title, flattening line breaks', () => {
    const [state] = press(start([]), 'n');
    const [pasted] = send(state, Message.Paste({ text: 'Plan\nv2.0' }));
    expect(dialog(pasted)).toMatchObject({ input: 'Plan v2.0' });
  });

  test('drops control characters from a paste and keeps the rest', () => {
    const [state] = press(start([]), 'n');
    const [pasted] = send(state, Message.Paste({ text: 'hello\u0007 wor\u001B[31mld\u007F' }));
    expect(dialog(pasted)).toMatchObject({ input: 'hello wor[31mld' });
  });

  test('pastes into a search and refreshes the results', () => {
    const [state] = press(start([task('Ship it')]), 'f');
    const [pasted] = send(state, Message.Paste({ text: 'ship' }));
    expect(dialog(pasted)).toMatchObject({ query: 'ship' });
    const search = dialog(pasted);
    expect(search?._tag === 'Search' && search.results.length > 0).toBe(true);
  });

  test('ignores a paste outside a text field', () => {
    const state = start([task('a')]);
    expect(send(state, Message.Paste({ text: 'x' }))).toEqual([state, []]);
    const [help] = send(state, Message.Key({ key: typed('?') }));
    expect(send(help, Message.Paste({ text: 'x' }))[0]).toEqual(help);
  });

  test('ignores a paste while the delete or move dialog is open', () => {
    for (const opener of ['x', 'v']) {
      const [open] = send(start([task('a'), task('b')]), Message.Key({ key: typed(opener) }));
      expect(dialog(open)?._tag).toBe(opener === 'x' ? 'DeleteTask' : 'MoveTask');
      expect(send(open, Message.Paste({ text: 'x' }))).toEqual([open, []]);
    }
  });
});

describe('results of actions', () => {
  test('reports copying, failed saves, and failed view saves', () => {
    const state = start([task('a')]);
    expect(feedback(send(state, Message.Copied({ ok: true }))[0])).toBe('Copied');
    expect(feedback(send(state, Message.Copied({ ok: false }))[0])).toBe('Copy failed');
    expect(feedback(send(state, Message.SaveFailed())[0])).toBe('Failed to save');
    expect(feedback(send(state, Message.ViewSaveFailed())[0])).toBe('Failed to save the view');
  });

  test('clears the feedback when it expires', () => {
    const [state] = press(start([task('a')]), 'up');
    expect(feedback(send(state, Message.FeedbackExpired())[0])).toBeUndefined();
  });
});

describe('a save that would overwrite another change', () => {
  test('says the project changed outside the screen', () => {
    const [state] = send(start([task('a')]), Message.SaveConflict());
    expect(feedback(state)).toBe(
      'Not saved: the project changed outside this screen. Quit and reopen it.'
    );
  });
});

/** A chain of `depth` tasks, each inside the one before, and the state with all of them entered. */
function entered(depth: number): AppState {
  let chain = task(`t${depth}`);
  for (let level = depth - 1; level >= 1; level -= 1) chain = task(`t${level}`, [chain]);
  const ids = Array.from({ length: depth }, (_, index) => `t${index + 1}`);
  return { ...start([chain]), path: ids };
}

describe('the nesting limit', () => {
  test(`creates a task at level ${MAX_DEPTH}`, () => {
    const [state] = press(entered(MAX_DEPTH - 1), 'n');
    expect(dialog(state)).toMatchObject({ _tag: 'NewTask' });
  });

  test(`refuses a task below level ${MAX_DEPTH} and says why`, () => {
    const [state, actions] = press(entered(MAX_DEPTH), 'n');
    expect(dialog(state)).toBeUndefined();
    expect(feedback(state)).toBe(`Tasks can nest at most ${MAX_DEPTH} levels deep`);
    expect(tags(actions)).not.toContain('Save');
  });
});
