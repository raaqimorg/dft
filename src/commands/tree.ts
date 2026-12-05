import { Console, Effect } from 'effect';
import type { Node } from '../data/schema';
import { ProjectStore } from '../data/storage';
import { formatCheckbox, printable } from '../format';

/** The project's tasks as indented lines, one per task, without the root. */
export function formatTree(root: Node, showStatus: boolean): ReadonlyArray<string> {
  const visit = (node: Node, depth: number): ReadonlyArray<string> => [
    `${'  '.repeat(depth)}${showStatus ? `${formatCheckbox(node.status)} ` : ''}${printable(node.title)}`,
    ...node.children.flatMap((child) => visit(child, depth + 1)),
  ];
  return root.children.flatMap((child) => visit(child, 0));
}

export const treeCommand = Effect.fn('treeCommand')(function* (
  projectName: string,
  options: { readonly status: boolean }
) {
  const project = yield* (yield* ProjectStore).load(projectName.toLowerCase());
  yield* Console.log(printable(project.project_name));
  for (const line of formatTree(project.root, options.status)) yield* Console.log(`  ${line}`);
});
