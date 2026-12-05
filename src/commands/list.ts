import { Console, Effect } from 'effect';
import { type ProjectSummary, ProjectStore } from '../data/storage';
import { printable } from '../format';

/** The lines `dft list` prints. */
export function formatProjectList(projects: ReadonlyArray<ProjectSummary>): ReadonlyArray<string> {
  if (projects.length === 0) return ["No projects found. Create one with 'dft new <name>'"];
  return [
    'Projects:',
    ...projects.map(
      ({ name, taskCount }) =>
        `  • ${printable(name)} (${taskCount} ${taskCount === 1 ? 'task' : 'tasks'})`
    ),
  ];
}

/** The warning `dft list` prints on stderr for a project file it cannot read. */
export function describeUnreadable(name: string): string {
  const shown = printable(name);
  return `Cannot read project '${shown}'. Run 'dft tree ${shown}' to see why.`;
}

export const listCommand = Effect.gen(function* () {
  const { projects, unreadable } = yield* (yield* ProjectStore).list;
  yield* Effect.forEach(formatProjectList(projects), (line) => Console.log(line), {
    discard: true,
  });
  yield* Effect.forEach(unreadable, (name) => Console.error(describeUnreadable(name)), {
    discard: true,
  });
}).pipe(Effect.withSpan('listCommand'));
