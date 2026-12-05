import { Effect } from 'effect';
import { ConfigStore } from '../data/config';
import { ProjectStore } from '../data/storage';
import { runTui } from '../tui/app';

export const openCommand = Effect.fn('openCommand')(function* (projectName: string) {
  const project = yield* (yield* ProjectStore).load(projectName.toLowerCase());
  const { viewMode } = yield* (yield* ConfigStore).load;
  yield* runTui(project, viewMode);
});
