import { Array as Arr, Option } from 'effect';
import { MAX_DEPTH, type Node } from './schema';

/**
 * The task tree is immutable: every change returns a new root and leaves the old one as it was.
 * Ids and times come in as arguments, so these functions stay pure.
 */

/** A new open task with no subtasks. */
export function newNode(title: string, id: string, createdAt: string): Node {
  return {
    id,
    title: title.trim(),
    status: 'open',
    children: [],
    created_at: createdAt,
    completed_at: null,
  };
}

export function findNode(root: Node, id: string): Option.Option<Node> {
  if (root.id === id) return Option.some(root);
  for (const child of root.children) {
    const found = findNode(child, id);
    if (Option.isSome(found)) return found;
  }
  return Option.none();
}

export function findParent(root: Node, childId: string): Option.Option<Node> {
  for (const child of root.children) {
    if (child.id === childId) return Option.some(root);
    const found = findParent(child, childId);
    if (Option.isSome(found)) return found;
  }
  return Option.none();
}

/** The nodes from the root down to `targetId`, both included. */
export function getNodePath(root: Node, targetId: string): Option.Option<ReadonlyArray<Node>> {
  if (root.id === targetId) return Option.some([root]);
  for (const child of root.children) {
    const path = getNodePath(child, targetId);
    if (Option.isSome(path)) return Option.some([root, ...path.value]);
  }
  return Option.none();
}

/** Counts every task under `node`, at any depth. */
export function countDescendants(node: Node): number {
  return node.children.reduce((count, child) => count + 1 + countDescendants(child), 0);
}

/** Replaces the node with id `id` by `change(node)`. Returns the same root when `id` is not in the tree. */
export function updateNode(root: Node, id: string, change: (node: Node) => Node): Node {
  if (root.id === id) return change(root);
  const children = root.children.map((child) => updateNode(child, id, change));
  return children.some((child, index) => child !== root.children[index])
    ? { ...root, children }
    : root;
}

/** Adds `node` as the last subtask of `parentId`. */
export function addChild(root: Node, parentId: string, node: Node): Node {
  return updateNode(root, parentId, (parent) => ({
    ...parent,
    children: [...parent.children, node],
  }));
}

export function editTitle(root: Node, id: string, title: string): Node {
  return updateNode(root, id, (node) => ({ ...node, title: title.trim() }));
}

/** The task and every task under it, marked done at `now`. */
export function markDone(node: Node, now: string): Node {
  return {
    ...node,
    status: 'done',
    completed_at: now,
    children: node.children.map((child) => markDone(child, now)),
  };
}

/** Only this task, marked open; its subtasks keep their status. */
export function markOpen(node: Node): Node {
  return { ...node, status: 'open', completed_at: null };
}

/** Reopens the task and every finished task above it, so no finished task has an open one under it. */
export function reopenNode(root: Node, id: string): Node {
  const path = getNodePath(root, id).pipe(Option.getOrElse((): ReadonlyArray<Node> => []));
  return path.reduce(
    (tree, node) => (node.status === 'done' ? updateNode(tree, node.id, markOpen) : tree),
    root
  );
}

/** Marks an open task done, or reopens a finished one. */
export function toggleStatus(root: Node, id: string, now: string): Node {
  return findNode(root, id).pipe(
    Option.match({
      onNone: () => root,
      onSome: (node) =>
        node.status === 'open'
          ? updateNode(root, id, (found) => markDone(found, now))
          : reopenNode(root, id),
    })
  );
}

/** Removes the task and its subtasks. None when `id` is the root or not in the tree. */
export function removeNode(root: Node, id: string): Option.Option<Node> {
  return findParent(root, id).pipe(
    Option.map((parent) =>
      updateNode(root, parent.id, (found) => ({
        ...found,
        children: found.children.filter((child) => child.id !== id),
      }))
    )
  );
}

/** Moves a task under a new parent. None for the root, a missing task, and a move into itself. */
export function moveNode(root: Node, id: string, targetParentId: string): Option.Option<Node> {
  return Option.gen(function* () {
    const node = yield* findNode(root, id);
    yield* findNode(root, targetParentId);
    if (Option.isSome(findNode(node, targetParentId))) return yield* Option.none();
    const without = yield* removeNode(root, id);
    return addChild(without, targetParentId, node);
  });
}

export type NodeWithPath = {
  readonly node: Node;
  /** The nodes from the root down to `node`, both included. */
  readonly path: ReadonlyArray<Node>;
};

function allNodes(node: Node, pathSoFar: ReadonlyArray<Node> = []): ReadonlyArray<NodeWithPath> {
  const path = [...pathSoFar, node];
  return [{ node, path }, ...node.children.flatMap((child) => allNodes(child, path))];
}

/** How many levels `node` and its subtasks span: 1 for a task with no subtasks. */
export function subtreeHeight(node: Node): number {
  return 1 + Math.max(0, ...node.children.map((child) => subtreeHeight(child)));
}

/**
 * Every node a task may move under: the root, and any task outside the moved task's own subtree
 * where the moved tasks stay within `maxDepth` levels below the root.
 */
export function getValidMoveTargets(
  root: Node,
  movingId: string,
  maxDepth = MAX_DEPTH
): ReadonlyArray<NodeWithPath> {
  const height = findNode(root, movingId).pipe(
    Option.map((node) => subtreeHeight(node)),
    Option.getOrElse(() => 1)
  );
  // A target's depth is its path length minus the root; the moved task lands one level below it.
  return allNodes(root).filter(
    ({ path }) => !path.some((node) => node.id === movingId) && path.length - 1 + height <= maxDepth
  );
}

/** Tasks whose title contains `query`, ignoring case. Never includes the root. */
export function searchNodes(root: Node, query: string): ReadonlyArray<NodeWithPath> {
  const needle = query.trim().toLowerCase();
  if (needle === '') return Arr.empty();
  return allNodes(root).filter(
    ({ node }) => node !== root && node.title.toLowerCase().includes(needle)
  );
}

/**
 * The tree with every id unique: the first copy of an id, in tree order from the root, keeps it,
 * and each later copy gets `newId()`. A hand-edited file can repeat an id, and every change
 * finds tasks by id, so one key press would otherwise change or delete several tasks.
 * Returns the same root when no id repeats.
 */
export function withUniqueIds(root: Node, newId: () => string): Node {
  const seen = new Set<string>();
  const visit = (node: Node): Node => {
    const id = seen.has(node.id) ? newId() : node.id;
    seen.add(id);
    const children = node.children.map((child) => visit(child));
    const childrenChanged = children.some((child, index) => child !== node.children[index]);
    if (id === node.id && !childrenChanged) return node;
    return { ...node, id, children };
  };
  return visit(root);
}
