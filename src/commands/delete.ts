import { Console, Effect, Terminal } from 'effect';
import { ProjectStore } from '../data/storage';
import { Cancelled, ProjectNotFound } from '../errors';

/** True for "y" and "yes", in any case. Anything else, including an empty line, means no. */
export function isYes(answer: string): boolean {
  return ['y', 'yes'].includes(answer.trim().toLowerCase());
}

/** Asks a yes-or-no question on the terminal. Ctrl+D or a closed input mean no; Ctrl+C stops dft. */
export const confirm = Effect.fn('confirm')(function* (question: string) {
  const terminal = yield* Terminal.Terminal;
  return yield* terminal.display(`${question} (y/N): `).pipe(
    Effect.andThen(terminal.readLine),
    Effect.map(isYes),
    Effect.orElseSucceed(() => false)
  );
});

export const deleteCommand = Effect.fn('deleteCommand')(function* (
  projectName: string,
  options: { readonly yes: boolean }
) {
  const store = yield* ProjectStore;
  const name = projectName.toLowerCase();
  if (!(yield* store.exists(name))) return yield* new ProjectNotFound({ project: name });
  if (!options.yes && !(yield* confirm(`Delete project '${name}'?`))) {
    return yield* new Cancelled();
  }
  yield* store.remove(name);
  yield* Console.log(`Deleted project '${name}'`);
});
