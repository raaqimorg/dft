import { Console, Effect } from 'effect';
import { ProjectStore, makeProject } from '../data/storage';
import { decodeProjectName } from '../data/validation';

export const newCommand = Effect.fn('newCommand')(function* (projectName: string) {
  const store = yield* ProjectStore;
  const project = yield* makeProject(yield* decodeProjectName(projectName));
  const name = project.project_name;
  yield* store.create(project);
  yield* Console.log(`Created project '${name}'`);
});
