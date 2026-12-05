import {
  Array as Arr,
  Context,
  DateTime,
  Effect,
  FileSystem,
  Layer,
  Option,
  Order,
  Path,
  Result,
  Schema,
} from 'effect';
import { ProjectAlreadyExists, ProjectCorrupted, ProjectNotFound, StorageError } from '../errors';
import { countDescendants, newNode, withUniqueIds } from './nodes';
import { AppPaths } from './paths';
import { MAX_DEPTH, Project, SCHEMA_VERSION } from './schema';
import { writeFileAtomic, writeFileExclusive } from './write-file';

/** A new, empty project named `name` in lowercase. The caller saves it. */
export function newProject(name: string, rootId: string, now: string): Project {
  return {
    project_name: name.toLowerCase(),
    version: SCHEMA_VERSION,
    created_at: now,
    modified_at: now,
    root: newNode('root', rootId, now),
  };
}

/** {@link newProject} with a fresh id and the current time. */
export const makeProject = Effect.fn('makeProject')(function* (name: string) {
  const now = DateTime.formatIso(yield* DateTime.now);
  return newProject(name, crypto.randomUUID(), now);
});

export type ProjectSummary = {
  readonly name: string;
  readonly taskCount: number;
  readonly createdAt: string;
};

/** What `ProjectStore.list` found: the projects it read, and the names of those it could not. */
export type ProjectListing = {
  readonly projects: ReadonlyArray<ProjectSummary>;
  readonly unreadable: ReadonlyArray<string>;
};

const newestFirst = Order.mapInput(
  Order.flip(Order.String),
  (summary: ProjectSummary) => summary.createdAt
);

/**
 * True when `name` names a file inside the projects folder. A name with a slash or a backslash
 * (a separator on Windows) could reach a file elsewhere, so the store treats it as no project.
 */
export function staysInProjectsFolder(name: string): boolean {
  return !/[/\\\0]/u.test(name);
}

const childrenOf = (value: unknown): ReadonlyArray<unknown> =>
  typeof value === 'object' &&
  value !== null &&
  'children' in value &&
  Array.isArray(value.children)
    ? value.children
    : [];

/**
 * True when the tasks in a parsed project file nest more than {@link MAX_DEPTH} levels below the
 * root. It walks one level at a time instead of recursing, so it cannot overflow the stack itself.
 */
export function nestsTooDeep(json: unknown): boolean {
  const root = typeof json === 'object' && json !== null && 'root' in json ? json.root : undefined;
  let level = childrenOf(root);
  for (let depth = 1; level.length > 0; depth += 1) {
    if (depth > MAX_DEPTH) return true;
    level = level.flatMap((node) => childrenOf(node));
  }
  return false;
}

const decodeJson = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Unknown));
const decodeProject = Schema.decodeUnknownEffect(Project);

/** Project files: one JSON file per project in the projects folder. */
export class ProjectStore extends Context.Service<
  ProjectStore,
  {
    exists(name: string): Effect.Effect<boolean>;
    /**
     * What identifies the project file's current contents: its change time and size, or none when
     * there is no file. A save compares it to spot a change made by another dft.
     */
    version(name: string): Effect.Effect<Option.Option<string>>;
    /**
     * Reads a project. Its `project_name` becomes the file's name, so a save writes back to the
     * same file, and a repeated task id is replaced with a new one.
     */
    load(name: string): Effect.Effect<Project, ProjectNotFound | ProjectCorrupted | StorageError>;
    /** Writes a new project, failing with ProjectAlreadyExists if its file exists, even in a race. */
    create(project: Project): Effect.Effect<void, ProjectAlreadyExists | StorageError>;
    /** Writes the project with `modified_at` set to now, and returns what it wrote. */
    save(project: Project): Effect.Effect<Project, StorageError>;
    /** Every readable project, newest first, and the names of the project files that fail to load. */
    readonly list: Effect.Effect<ProjectListing>;
    remove(name: string): Effect.Effect<void, ProjectNotFound | StorageError>;
  }
>()('dft/data/ProjectStore') {
  static readonly layer = Layer.effect(
    ProjectStore,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const paths = yield* AppPaths;

      const exists = (name: string) =>
        staysInProjectsFolder(name)
          ? fs.exists(paths.projectPath(name)).pipe(Effect.orElseSucceed(() => false))
          : Effect.succeed(false);

      const version = (name: string) =>
        staysInProjectsFolder(name)
          ? fs.stat(paths.projectPath(name)).pipe(
              Effect.map((info) =>
                Option.some(
                  `${Option.getOrElse(info.mtime, () => new Date(0)).getTime()}:${info.size}`
                )
              ),
              Effect.orElseSucceed(() => Option.none<string>())
            )
          : Effect.succeed(Option.none<string>());

      const load = Effect.fn('ProjectStore.load')(function* (name: string) {
        if (!(yield* exists(name))) return yield* new ProjectNotFound({ project: name });
        const corrupted =
          (problem: 'json' | 'structure') => (error: { readonly message: string }) =>
            new ProjectCorrupted({
              project: name,
              problem,
              detail: error.message.replaceAll(/\s*\n\s*/gu, ' '),
            });
        const text = yield* fs
          .readFileString(paths.projectPath(name))
          .pipe(
            Effect.mapError((cause) =>
              cause.reason._tag === 'NotFound'
                ? new ProjectNotFound({ project: name })
                : new StorageError({ action: 'read the project file', cause })
            )
          );
        const json = yield* decodeJson(text).pipe(Effect.mapError(corrupted('json')));
        if (nestsTooDeep(json)) {
          return yield* corrupted('structure')({
            message: `tasks are nested more than ${MAX_DEPTH} levels deep`,
          });
        }
        const project = yield* decodeProject(json).pipe(Effect.mapError(corrupted('structure')));
        return {
          ...project,
          project_name: name.toLowerCase(),
          root: withUniqueIds(project.root, () => crypto.randomUUID()),
        };
      });

      const save = Effect.fn('ProjectStore.save')(function* (project: Project) {
        if (!staysInProjectsFolder(project.project_name)) {
          return yield* new StorageError({
            action: 'write the project file',
            cause: `the name '${project.project_name}' points outside the projects folder`,
          });
        }
        const saved: Project = {
          ...project,
          modified_at: DateTime.formatIso(yield* DateTime.now),
        };
        yield* writeFileAtomic(
          paths.projectPath(project.project_name),
          JSON.stringify(Schema.encodeSync(Project)(saved), null, 2)
        ).pipe(
          Effect.provideService(FileSystem.FileSystem, fs),
          Effect.provideService(Path.Path, path),
          Effect.mapError((cause) => new StorageError({ action: 'write the project file', cause }))
        );
        return saved;
      });

      const create = Effect.fn('ProjectStore.create')(function* (project: Project) {
        const name = project.project_name;
        if (!staysInProjectsFolder(name)) {
          return yield* new StorageError({
            action: 'write the project file',
            cause: `the name '${name}' points outside the projects folder`,
          });
        }
        yield* writeFileExclusive(
          paths.projectPath(name),
          JSON.stringify(Schema.encodeSync(Project)(project), null, 2)
        ).pipe(
          Effect.provideService(FileSystem.FileSystem, fs),
          Effect.provideService(Path.Path, path),
          Effect.mapError((cause) =>
            cause.reason._tag === 'AlreadyExists'
              ? new ProjectAlreadyExists({ project: name })
              : new StorageError({ action: 'write the project file', cause })
          )
        );
      });

      const projectNames = fs.readDirectory(paths.projectsDir).pipe(
        Effect.map((files) =>
          files.filter((file) => file.endsWith('.json')).map((file) => file.slice(0, -5))
        ),
        Effect.orElseSucceed((): ReadonlyArray<string> => [])
      );

      const list = Effect.gen(function* () {
        const names = yield* projectNames;
        const loaded = yield* Effect.forEach(names, (name) => Effect.result(load(name)), {
          concurrency: 'unbounded',
        });
        const [projects, unreadable] = Arr.partition(Arr.zip(names, loaded), ([name, result]) =>
          Result.isSuccess(result) ? Result.succeed(result.success) : Result.fail(name)
        );
        const summaries = projects.map((project): ProjectSummary => ({
          name: project.project_name,
          taskCount: countDescendants(project.root),
          createdAt: project.created_at,
        }));
        return {
          projects: Arr.sort(summaries, newestFirst),
          unreadable: Arr.sort(unreadable, Order.String),
        };
      });

      const remove = Effect.fn('ProjectStore.remove')(function* (name: string) {
        if (!(yield* exists(name))) return yield* new ProjectNotFound({ project: name });
        yield* fs.remove(paths.projectPath(name)).pipe(
          Effect.mapError((cause) =>
            // Another delete got there between the check above and this one.
            cause.reason._tag === 'NotFound'
              ? new ProjectNotFound({ project: name })
              : new StorageError({ action: 'delete the project file', cause })
          )
        );
      });

      return ProjectStore.of({ exists, version, load, create, save, list, remove });
    })
  );
}
