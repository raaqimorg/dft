import { describe, expect, test } from 'bun:test';
import { Effect, FileSystem, Option, Schema } from 'effect';
import { runTest, storedProject as project, storedTask as task } from '../test-layers';
import { AppPaths } from './paths';
import { MAX_DEPTH, Project } from './schema';
import { makeProject, newProject, ProjectStore } from './storage';

/** Writes `text` as the file of project `name`, bypassing the store. */
const writeRaw = (name: string, text: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const paths = yield* AppPaths;
    yield* fs.makeDirectory(paths.projectsDir, { recursive: true });
    yield* fs.writeFileString(paths.projectPath(name), text);
  });

const readRaw = (name: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    return yield* fs.readFileString((yield* AppPaths).projectPath(name));
  });

/** A project file as dft 2 wrote it, with its open count. */
const DFT2_FILE = JSON.stringify({
  project_name: 'old',
  version: '1.0.0',
  created_at: '2024-01-01T00:00:00.000Z',
  modified_at: '2024-01-02T00:00:00.000Z',
  open_count: 7,
  root: {
    id: '00000000-0000-4000-8000-000000000000',
    title: 'root',
    status: 'open',
    children: [
      {
        id: '11111111-1111-4111-8111-111111111111',
        title: 'Task',
        status: 'done',
        children: [],
        created_at: '2024-01-01T00:00:00.000Z',
        completed_at: '2024-01-02T00:00:00.000Z',
      },
    ],
    created_at: '2024-01-01T00:00:00.000Z',
    completed_at: null,
  },
});

describe('newProject', () => {
  test('builds an empty project with a lowercase name', () => {
    const created = newProject('Plan', 'root-id', '2026-01-01T00:00:00.000Z');
    expect(created.project_name).toBe('plan');
    expect(created.version).toBe('1.0.0');
    expect(created.root).toMatchObject({ id: 'root-id', title: 'root', children: [] });
  });
});

describe('makeProject', () => {
  test('gives the root a UUID and stamps the current time', async () => {
    const created = await Effect.runPromise(makeProject('plan'));
    expect(created.root.id).toHaveLength(36);
    expect(created.created_at).toBe(created.modified_at);
    expect(Number.isNaN(Date.parse(created.created_at))).toBe(false);
  });
});

describe('ProjectStore.save and load', () => {
  test('round-trips a project', async () => {
    const original = project([task('a', [task('b')])]);
    const loaded = await runTest(
      Effect.gen(function* () {
        const store = yield* ProjectStore;
        yield* store.save(original);
        return yield* store.load('plan');
      })
    );
    expect(loaded.root).toEqual(original.root);
  });

  test('sets modified_at and returns what it wrote', async () => {
    const original = project([]);
    const saved = await runTest(ProjectStore.use((store) => store.save(original)));
    expect(saved.modified_at).not.toBe(original.modified_at);
    expect(saved.created_at).toBe(original.created_at);
  });

  test('writes readable JSON in the shape dft 1 and 2 read', async () => {
    const text = await runTest(
      Effect.gen(function* () {
        yield* (yield* ProjectStore).save(project([task('a')]));
        return yield* readRaw('plan');
      })
    );
    expect(text).toContain('\n  "project_name": "plan"');
    const parsed = Schema.decodeUnknownSync(Schema.fromJsonString(Project))(text);
    expect(Object.keys(parsed)).toEqual([
      'project_name',
      'version',
      'created_at',
      'modified_at',
      'root',
    ]);
  });

  test('reads a dft 2 file and keeps its open count', async () => {
    const loaded = await runTest(
      Effect.gen(function* () {
        yield* writeRaw('old', DFT2_FILE);
        return yield* (yield* ProjectStore).load('old');
      })
    );
    expect(loaded.open_count).toBe(7);
    expect(loaded.root.children[0]?.status).toBe('done');
  });

  test('fails with ProjectNotFound for a missing project', async () => {
    const error = await runTest(Effect.flip(ProjectStore.use((store) => store.load('nope'))));
    expect(error._tag).toBe('ProjectNotFound');
    expect(error.message).toBe(
      "Project 'nope' not found. Use 'dft list' to see available projects."
    );
  });

  test('fails with ProjectCorrupted for invalid JSON', async () => {
    const error = await runTest(
      Effect.gen(function* () {
        yield* writeRaw('bad', '{not json');
        return yield* Effect.flip((yield* ProjectStore).load('bad'));
      })
    );
    expect(error.message).toBe("Project 'bad' has invalid JSON. The file may be corrupted.");
  });

  test('fails with ProjectCorrupted, on one line, for a wrong shape', async () => {
    const error = await runTest(
      Effect.gen(function* () {
        yield* writeRaw('bad', JSON.stringify({ ...JSON.parse(DFT2_FILE), version: 1 }));
        return yield* Effect.flip((yield* ProjectStore).load('bad'));
      })
    );
    expect(error._tag).toBe('ProjectCorrupted');
    expect(error.message).toStartWith("Project 'bad' has an invalid structure:");
    expect(error.message).toContain('version');
    expect(error.message).not.toContain('\n');
  });

  test('rejects a task id that is not 36 characters', async () => {
    const file = JSON.parse(DFT2_FILE);
    file.root.children[0].id = 'short';
    const error = await runTest(
      Effect.gen(function* () {
        yield* writeRaw('bad', JSON.stringify(file));
        return yield* Effect.flip((yield* ProjectStore).load('bad'));
      })
    );
    expect(error.message).toContain('id must be a 36-character UUID');
  });
});

/** The opening of a task object whose `children` array is still open. */
const openTask = (title: string) =>
  `{"id":"${crypto.randomUUID()}","title":"${title}","status":"open","created_at":"2024-01-01","completed_at":null,"children":[`;

/** A project file whose tasks nest `depth` levels below the root, built as text to avoid recursion. */
function nestedProjectFile(depth: number): string {
  return [
    '{"project_name":"deep","version":"1.0.0","created_at":"2024-01-01","modified_at":"2024-01-01","root":',
    openTask('root'),
    Array.from({ length: depth }, () => openTask('t')).join(''),
    ']}'.repeat(depth + 1),
    '}',
  ].join('');
}

describe('ProjectStore and names that leave the projects folder', () => {
  /** Saves a valid project at `<appDir>/outside.json`, which the name `../outside` points to. */
  const writeOutside = Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const { appDir } = yield* AppPaths;
    yield* fs.makeDirectory(appDir, { recursive: true });
    yield* fs.writeFileString(`${appDir}/outside.json`, DFT2_FILE);
    return `${appDir}/outside.json`;
  });

  test('exists and load treat them as missing', async () => {
    const [found, error] = await runTest(
      Effect.gen(function* () {
        yield* writeOutside;
        const store = yield* ProjectStore;
        return [yield* store.exists('../outside'), yield* Effect.flip(store.load('../outside'))];
      })
    );
    expect(found).toBe(false);
    expect(error._tag).toBe('ProjectNotFound');
  });

  test('remove leaves the file outside the projects folder alone', async () => {
    const [error, stillThere] = await runTest(
      Effect.gen(function* () {
        const file = yield* writeOutside;
        const refusal = yield* Effect.flip((yield* ProjectStore).remove('../outside'));
        return [refusal, yield* (yield* FileSystem.FileSystem).exists(file)];
      })
    );
    expect(error._tag).toBe('ProjectNotFound');
    expect(stillThere).toBe(true);
  });

  test('refuses a backslash, which Windows reads as a separator', async () => {
    expect(await runTest(ProjectStore.use((store) => store.exists('..\\outside')))).toBe(false);
  });

  test('save refuses a project whose name leaves the folder', async () => {
    const [error, written] = await runTest(
      Effect.gen(function* () {
        const refusal = yield* Effect.flip((yield* ProjectStore).save(project([], '../escaped')));
        const { appDir } = yield* AppPaths;
        return [refusal, yield* (yield* FileSystem.FileSystem).exists(`${appDir}/escaped.json`)];
      })
    );
    expect(error._tag).toBe('StorageError');
    expect(written).toBe(false);
  });
});

describe('ProjectStore and deep nesting', () => {
  test(`loads tasks nested ${MAX_DEPTH} levels deep`, async () => {
    const loaded = await runTest(
      Effect.gen(function* () {
        yield* writeRaw('deep', nestedProjectFile(MAX_DEPTH));
        return yield* (yield* ProjectStore).load('deep');
      })
    );
    expect(loaded.project_name).toBe('deep');
  });

  test('refuses deeper nesting with a message instead of a crash', async () => {
    const error = await runTest(
      Effect.gen(function* () {
        yield* writeRaw('deep', nestedProjectFile(20_000));
        return yield* Effect.flip((yield* ProjectStore).load('deep'));
      })
    );
    expect(error._tag).toBe('ProjectCorrupted');
    expect(error.message).toBe(
      `Project 'deep' has an invalid structure: tasks are nested more than ${MAX_DEPTH} levels deep`
    );
  });

  test('list reports the file as unreadable and lists the rest', async () => {
    const list = await runTest(
      Effect.gen(function* () {
        yield* (yield* ProjectStore).save(project([]));
        yield* writeRaw('deep', nestedProjectFile(20_000));
        return yield* (yield* ProjectStore).list;
      })
    );
    expect(list.projects.map(({ name }) => name)).toEqual(['plan']);
    expect(list.unreadable).toEqual(['deep']);
  });
});

describe('ProjectStore.load and read errors', () => {
  test('fails with StorageError, not invalid JSON, for a file it may not read', async () => {
    const error = await runTest(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        yield* writeRaw('locked', DFT2_FILE);
        const path = (yield* AppPaths).projectPath('locked');
        yield* fs.chmod(path, 0o000);
        return yield* Effect.flip((yield* ProjectStore).load('locked')).pipe(
          Effect.ensuring(Effect.orDie(fs.chmod(path, 0o644)))
        );
      })
    );
    expect(error._tag).toBe('StorageError');
    expect(error.message).toStartWith('Cannot read the project file: ');
  });

  test('fails with StorageError for a folder named like a project file', async () => {
    const error = await runTest(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        yield* fs.makeDirectory((yield* AppPaths).projectPath('dir'), { recursive: true });
        return yield* Effect.flip((yield* ProjectStore).load('dir'));
      })
    );
    expect(error._tag).toBe('StorageError');
  });
});

describe('ProjectStore.load and the file name', () => {
  test('names the project after its file, so a save writes back to that file', async () => {
    const [loaded, files, listed] = await runTest(
      Effect.gen(function* () {
        const store = yield* ProjectStore;
        yield* writeRaw(
          'mismatch',
          DFT2_FILE.replace('"project_name":"old"', '"project_name":"renamed"')
        );
        const mismatched = yield* store.load('mismatch');
        yield* store.save(mismatched);
        const fs = yield* FileSystem.FileSystem;
        return [
          mismatched.project_name,
          yield* fs.readDirectory((yield* AppPaths).projectsDir),
          (yield* store.list).projects.map(({ name }) => name),
        ] as const;
      })
    );
    expect(loaded).toBe('mismatch');
    expect(files).toEqual(['mismatch.json']);
    expect(listed).toEqual(['mismatch']);
  });
});

describe('ProjectStore.load and duplicate ids', () => {
  test('gives each copy of a duplicated id a new UUID', async () => {
    const root = await runTest(
      Effect.gen(function* () {
        const shared = '22222222-2222-4222-8222-222222222222';
        const file = JSON.parse(DFT2_FILE);
        file.root.children = [
          { ...file.root.children[0], id: shared, title: 'first' },
          { ...file.root.children[0], id: shared, title: 'second' },
        ];
        yield* writeRaw('dupes', JSON.stringify(file));
        return (yield* (yield* ProjectStore).load('dupes')).root;
      })
    );
    const [first, second] = root.children;
    expect(first?.id).toBe('22222222-2222-4222-8222-222222222222');
    expect(second?.id).toHaveLength(36);
    expect(second?.id).not.toBe(first?.id);
  });
});

describe('ProjectStore.create', () => {
  test('writes a new project', async () => {
    const loaded = await runTest(
      Effect.gen(function* () {
        const store = yield* ProjectStore;
        yield* store.create(project([task('a')]));
        return yield* store.load('plan');
      })
    );
    expect(loaded.root.children.map(({ title }) => title)).toEqual(['a']);
  });

  test('lets exactly one of many parallel creates of one name succeed', async () => {
    const outcomes = await runTest(
      Effect.gen(function* () {
        const store = yield* ProjectStore;
        return yield* Effect.forEach(
          Array.from({ length: 25 }, () => project([])),
          (next) =>
            store.create(next).pipe(
              Effect.as('created'),
              Effect.catch((error) => Effect.succeed(error._tag))
            ),
          { concurrency: 'unbounded' }
        );
      })
    );
    expect(outcomes.filter((outcome) => outcome === 'created')).toHaveLength(1);
    expect(outcomes.filter((outcome) => outcome === 'ProjectAlreadyExists')).toHaveLength(24);
  });

  test('refuses a name that leaves the projects folder', async () => {
    const error = await runTest(
      Effect.flip(ProjectStore.use((store) => store.create(project([], '../escaped'))))
    );
    expect(error._tag).toBe('StorageError');
  });
});

describe('ProjectStore.version', () => {
  test('is none for a missing project and changes with each save', async () => {
    const [missing, first, second] = await runTest(
      Effect.gen(function* () {
        const store = yield* ProjectStore;
        const before = yield* store.version('plan');
        yield* store.save(project([]));
        const afterFirst = yield* store.version('plan');
        yield* store.save(project([task('a')]));
        return [before, afterFirst, yield* store.version('plan')] as const;
      })
    );
    expect(Option.isNone(missing)).toBe(true);
    expect(Option.isSome(first)).toBe(true);
    expect(second).not.toEqual(first);
  });
});

describe('ProjectStore and fields this version does not know', () => {
  test('keeps them when it saves the project', async () => {
    const saved = await runTest(
      Effect.gen(function* () {
        const file = JSON.parse(DFT2_FILE);
        file.future_field = { kept: true };
        file.root.children[0].priority = 'high';
        yield* writeRaw('old', JSON.stringify(file));
        const store = yield* ProjectStore;
        yield* store.save(yield* store.load('old'));
        return JSON.parse(yield* readRaw('old'));
      })
    );
    expect(saved.future_field).toEqual({ kept: true });
    expect(saved.root.children[0].priority).toBe('high');
  });
});

describe('ProjectStore.exists', () => {
  test('is true only for a saved project, ignoring case', async () => {
    const result = await runTest(
      Effect.gen(function* () {
        const store = yield* ProjectStore;
        const before = yield* store.exists('plan');
        yield* store.save(project([]));
        return [before, yield* store.exists('plan'), yield* store.exists('PLAN')];
      })
    );
    expect(result).toEqual([false, true, true]);
  });
});

describe('ProjectStore.list', () => {
  test('is empty when there is no projects folder', async () => {
    expect(await runTest(ProjectStore.use((store) => store.list))).toEqual({
      projects: [],
      unreadable: [],
    });
  });

  test('lists projects newest first with their task counts', async () => {
    const list = await runTest(
      Effect.gen(function* () {
        const store = yield* ProjectStore;
        yield* store.save({ ...project([task('a')], 'older'), created_at: '2025-01-01' });
        yield* store.save({
          ...project([task('a', [task('b')])], 'newer'),
          created_at: '2026-01-01',
        });
        return yield* store.list;
      })
    );
    expect(list.projects).toEqual([
      { name: 'newer', taskCount: 2, createdAt: '2026-01-01' },
      { name: 'older', taskCount: 1, createdAt: '2025-01-01' },
    ]);
  });

  test('names the files that fail to load and ignores files that are not JSON', async () => {
    const list = await runTest(
      Effect.gen(function* () {
        yield* (yield* ProjectStore).save(project([]));
        yield* writeRaw('broken', '{');
        const fs = yield* FileSystem.FileSystem;
        yield* fs.writeFileString(`${(yield* AppPaths).projectsDir}/notes.txt`, 'x');
        return yield* (yield* ProjectStore).list;
      })
    );
    expect(list.projects.map(({ name }) => name)).toEqual(['plan']);
    expect(list.unreadable).toEqual(['broken']);
  });
});

describe('ProjectStore.remove', () => {
  test('deletes the project file', async () => {
    const exists = await runTest(
      Effect.gen(function* () {
        const store = yield* ProjectStore;
        yield* store.save(project([]));
        yield* store.remove('plan');
        return yield* store.exists('plan');
      })
    );
    expect(exists).toBe(false);
  });

  test('fails with ProjectNotFound for a missing project', async () => {
    const error = await runTest(Effect.flip(ProjectStore.use((store) => store.remove('nope'))));
    expect(error._tag).toBe('ProjectNotFound');
  });

  test('fails with ProjectNotFound, not StorageError, when another delete wins the race', async () => {
    const outcomes = await runTest(
      Effect.gen(function* () {
        const store = yield* ProjectStore;
        yield* store.save(project([]));
        return yield* Effect.forEach(
          Array.from({ length: 20 }, () => 'plan'),
          (name) =>
            store.remove(name).pipe(
              Effect.as('deleted'),
              Effect.catch((error) => Effect.succeed(error._tag))
            ),
          { concurrency: 'unbounded' }
        );
      })
    );
    // Bun's rm can report success to several racing calls, so only the losers' error is checked.
    expect(outcomes).toContain('deleted');
    expect(
      outcomes.filter((outcome) => outcome !== 'deleted' && outcome !== 'ProjectNotFound')
    ).toEqual([]);
  });

  test('fails with StorageError when the folder refuses the delete', async () => {
    const error = await runTest(
      Effect.gen(function* () {
        const store = yield* ProjectStore;
        const fs = yield* FileSystem.FileSystem;
        const { projectsDir } = yield* AppPaths;
        yield* store.save(project([]));
        yield* fs.chmod(projectsDir, 0o555);
        return yield* Effect.flip(store.remove('plan')).pipe(
          Effect.ensuring(Effect.orDie(fs.chmod(projectsDir, 0o755)))
        );
      })
    );
    expect(error._tag).toBe('StorageError');
    expect(error.message).toStartWith('Cannot delete the project file: ');
  });
});
