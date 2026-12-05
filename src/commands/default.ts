import { Effect, Option } from 'effect';
import { ConfigStore, rankByOpens } from '../data/config';
import { ProjectStore } from '../data/storage';
import { listCommand } from './list';
import { openCommand } from './open';

/** The existing project opened most often; ties go to the first name alphabetically. */
export const findMostOpenedProject = Effect.gen(function* () {
  const store = yield* ProjectStore;
  const { openCounts } = yield* (yield* ConfigStore).load;
  return yield* Effect.findFirst(rankByOpens(openCounts), (name) => store.exists(name));
});

/** A bare `dft`: reopen the last project, else the most opened one, else list projects. */
export const defaultCommand = Effect.gen(function* () {
  const store = yield* ProjectStore;
  const { lastOpenedProject } = yield* (yield* ConfigStore).load;
  if (lastOpenedProject !== undefined && (yield* store.exists(lastOpenedProject))) {
    return yield* openCommand(lastOpenedProject);
  }
  return yield* Option.match(yield* findMostOpenedProject, {
    onNone: () => listCommand,
    onSome: openCommand,
  });
}).pipe(Effect.withSpan('defaultCommand'));
