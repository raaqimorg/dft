import { describe, expect, test } from 'bun:test';
import { Option } from 'effect';
import { project, task } from '../test-layers';
import {
  addChild,
  countDescendants,
  editTitle,
  findNode,
  findParent,
  getNodePath,
  getValidMoveTargets,
  markDone,
  markOpen,
  moveNode,
  newNode,
  removeNode,
  reopenNode,
  searchNodes,
  toggleStatus,
  updateNode,
  withUniqueIds,
} from './nodes';
import type { Node } from './schema';

const NOW = '2026-02-02T00:00:00.000Z';

function ids(nodes: ReadonlyArray<Node>): ReadonlyArray<string> {
  return nodes.map((node) => node.id);
}

function get(root: Node, id: string): Node {
  return Option.getOrThrow(findNode(root, id));
}

/** root > a > (a1 > a1x), b */
const tree = (): Node => project([task('a', [task('a1', [task('a1x')])]), task('b')]).root;

describe('newNode', () => {
  test('creates an open task with no subtasks', () => {
    expect(newNode('Ship', 'id-1', NOW)).toEqual({
      id: 'id-1',
      title: 'Ship',
      status: 'open',
      children: [],
      created_at: NOW,
      completed_at: null,
    });
  });

  test('trims the title', () => {
    expect(newNode('  Spaced  ', 'id', NOW).title).toBe('Spaced');
  });
});

describe('findNode', () => {
  test('finds the root', () => {
    const root = tree();
    expect(findNode(root, 'root')).toEqual(Option.some(root));
  });

  test('finds a nested task', () => {
    expect(Option.map(findNode(tree(), 'a1x'), (node) => node.id)).toEqual(Option.some('a1x'));
  });

  test('returns None for a missing task', () => {
    expect(Option.isNone(findNode(tree(), 'nope'))).toBe(true);
  });
});

describe('findParent', () => {
  test('finds the parent of a top-level task', () => {
    expect(Option.map(findParent(tree(), 'a'), (node) => node.id)).toEqual(Option.some('root'));
  });

  test('finds the parent of a nested task', () => {
    expect(Option.map(findParent(tree(), 'a1x'), (node) => node.id)).toEqual(Option.some('a1'));
  });

  test('returns None for the root', () => {
    expect(Option.isNone(findParent(tree(), 'root'))).toBe(true);
  });
});

describe('getNodePath', () => {
  test('lists the nodes from the root down', () => {
    expect(Option.map(getNodePath(tree(), 'a1x'), ids)).toEqual(
      Option.some(['root', 'a', 'a1', 'a1x'])
    );
  });

  test('returns None for a missing task', () => {
    expect(Option.isNone(getNodePath(tree(), 'nope'))).toBe(true);
  });
});

describe('countDescendants', () => {
  test('counts tasks at every depth', () => {
    expect(countDescendants(tree())).toBe(4);
    expect(countDescendants(task('leaf'))).toBe(0);
  });
});

describe('updateNode', () => {
  test('leaves the original tree unchanged', () => {
    const root = tree();
    const before = structuredClone(root);
    updateNode(root, 'a1x', (node) => ({ ...node, title: 'changed' }));
    expect(root).toEqual(before);
  });

  test('keeps untouched branches as the same objects', () => {
    const root = tree();
    const next = updateNode(root, 'a1x', (node) => ({ ...node, title: 'changed' }));
    expect(get(next, 'b')).toBe(get(root, 'b'));
    expect(get(next, 'a1x').title).toBe('changed');
  });

  test('returns the same root when the task is missing', () => {
    const root = tree();
    expect(updateNode(root, 'nope', (node) => node)).toBe(root);
  });
});

describe('addChild', () => {
  test('adds the task last under its parent', () => {
    const next = addChild(tree(), 'a', newNode('a2', 'a2', NOW));
    expect(ids(get(next, 'a').children)).toEqual(['a1', 'a2']);
  });
});

describe('editTitle', () => {
  test('changes and trims the title', () => {
    expect(get(editTitle(tree(), 'b', '  New  '), 'b').title).toBe('New');
  });
});

describe('markDone', () => {
  test('marks the task and every task under it done', () => {
    const done = markDone(get(tree(), 'a'), NOW);
    expect([done.status, get(done, 'a1').status, get(done, 'a1x').status]).toEqual([
      'done',
      'done',
      'done',
    ]);
    expect(done.completed_at).toBe(NOW);
  });
});

describe('markOpen', () => {
  test('opens only the task itself', () => {
    const opened = markOpen(markDone(get(tree(), 'a'), NOW));
    expect(opened.status).toBe('open');
    expect(opened.completed_at).toBeNull();
    expect(get(opened, 'a1').status).toBe('done');
  });
});

describe('toggleStatus', () => {
  test('marks an open task done', () => {
    expect(get(toggleStatus(tree(), 'b', NOW), 'b').status).toBe('done');
  });

  test('reopens a finished task', () => {
    const done = toggleStatus(tree(), 'b', NOW);
    expect(get(toggleStatus(done, 'b', NOW), 'b').status).toBe('open');
  });

  test('returns the same tree for a missing task', () => {
    const root = tree();
    expect(toggleStatus(root, 'nope', NOW)).toBe(root);
  });
});

describe('reopenNode', () => {
  test('reopens every finished task above the reopened one', () => {
    const done = toggleStatus(tree(), 'a', NOW);
    const reopened = reopenNode(done, 'a1x');
    expect(get(reopened, 'a1x').status).toBe('open');
    expect(get(reopened, 'a1').status).toBe('open');
    expect(get(reopened, 'a').status).toBe('open');
    expect(get(reopened, 'a').completed_at).toBeNull();
  });

  test('leaves finished siblings finished', () => {
    const root = project([task('p', [task('child'), task('sibling')])]).root;
    const reopened = reopenNode(toggleStatus(root, 'p', NOW), 'child');
    expect(get(reopened, 'sibling').status).toBe('done');
  });
});

describe('removeNode', () => {
  test('removes the task and its subtasks', () => {
    const next = Option.getOrThrow(removeNode(tree(), 'a'));
    expect(ids(next.children)).toEqual(['b']);
    expect(Option.isNone(findNode(next, 'a1x'))).toBe(true);
  });

  test('refuses the root and missing tasks', () => {
    expect(Option.isNone(removeNode(tree(), 'root'))).toBe(true);
    expect(Option.isNone(removeNode(tree(), 'nope'))).toBe(true);
  });
});

describe('moveNode', () => {
  test('moves a task under a new parent', () => {
    const next = Option.getOrThrow(moveNode(tree(), 'a1x', 'b'));
    expect(ids(get(next, 'a1').children)).toEqual([]);
    expect(ids(get(next, 'b').children)).toEqual(['a1x']);
  });

  test('moves a task to the top level', () => {
    const next = Option.getOrThrow(moveNode(tree(), 'a1x', 'root'));
    expect(ids(next.children)).toEqual(['a', 'b', 'a1x']);
  });

  test('refuses a move into the task itself or under it', () => {
    expect(Option.isNone(moveNode(tree(), 'a', 'a'))).toBe(true);
    expect(Option.isNone(moveNode(tree(), 'a', 'a1x'))).toBe(true);
  });

  test('refuses the root, a missing task, and a missing target', () => {
    expect(Option.isNone(moveNode(tree(), 'root', 'b'))).toBe(true);
    expect(Option.isNone(moveNode(tree(), 'nope', 'b'))).toBe(true);
    expect(Option.isNone(moveNode(tree(), 'b', 'nope'))).toBe(true);
  });
});

describe('getValidMoveTargets', () => {
  test('offers the root and every task outside the moved subtree', () => {
    expect(getValidMoveTargets(tree(), 'a').map(({ node }) => node.id)).toEqual(['root', 'b']);
  });

  test('leaves out targets that would nest the moved subtree past the limit', () => {
    // a1x sits 3 levels deep; moving b (height 1) under it would reach level 4.
    expect(getValidMoveTargets(tree(), 'b', 3).map(({ node }) => node.id)).toEqual([
      'root',
      'a',
      'a1',
    ]);
    // a1 (height 2) under b would reach level 3, which a limit of 2 refuses.
    expect(getValidMoveTargets(tree(), 'a1', 2).map(({ node }) => node.id)).toEqual(['root']);
  });

  test('gives each target its path from the root', () => {
    const target = getValidMoveTargets(tree(), 'b').find(({ node }) => node.id === 'a1x');
    expect(target && ids(target.path)).toEqual(['root', 'a', 'a1', 'a1x']);
  });
});

describe('searchNodes', () => {
  test('matches titles ignoring case', () => {
    const root = project([task('Write Docs'), task('ship')]).root;
    expect(searchNodes(root, 'DOCS').map(({ node }) => node.id)).toEqual(['Write Docs']);
  });

  test('returns nothing for a blank query', () => {
    expect(searchNodes(tree(), '   ')).toEqual([]);
  });

  test('never returns the hidden root', () => {
    const root = project([task('Write the root cause')]).root;
    expect(searchNodes(root, 'root').map(({ node }) => node.id)).toEqual(['Write the root cause']);
  });
});

/** Ids `new-1`, `new-2`, and so on. */
function counter(): () => string {
  let next = 0;
  return () => {
    next += 1;
    return `new-${next}`;
  };
}

describe('withUniqueIds', () => {
  test('returns the same tree when every id is unique', () => {
    const root = tree();
    expect(withUniqueIds(root, counter())).toBe(root);
  });

  test('keeps the first copy of an id, in tree order, and renumbers the rest', () => {
    // root > outer(X) > inner(X), then a sibling(X) and a task with the root's id.
    const root = project([
      { ...task('outer', [{ ...task('inner'), id: 'X' }]), id: 'X' },
      { ...task('sibling'), id: 'X' },
      { ...task('rooty'), id: 'root' },
    ]).root;
    const fixed = withUniqueIds(root, counter());
    expect(fixed.id).toBe('root');
    expect(fixed.children.map((node) => [node.title, node.id])).toEqual([
      ['outer', 'X'],
      ['sibling', 'new-2'],
      ['rooty', 'new-3'],
    ]);
    expect(fixed.children[0]?.children.map((node) => [node.title, node.id])).toEqual([
      ['inner', 'new-1'],
    ]);
  });
});
