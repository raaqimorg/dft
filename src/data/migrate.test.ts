import { describe, expect, test } from 'bun:test';
import { BunServices } from '@effect/platform-bun';
import { Effect, FileSystem, Layer } from 'effect';
import { runTest } from '../test-layers';
import { migrateAppDir } from './migrate';
import { AppPaths } from './paths';

/** AppPaths on the test's folder, but as if DFT_DATA_DIR were unset. */
const notOverridden = Effect.gen(function* () {
  const paths = yield* AppPaths;
  return { ...paths, isOverridden: false };
});

const writeProject = (dir: string, text: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    yield* fs.makeDirectory(`${dir}/projects`, { recursive: true });
    yield* fs.writeFileString(`${dir}/projects/plan.json`, text);
  });

const readProject = (dir: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = `${dir}/projects/plan.json`;
    return (yield* fs.exists(path)) ? yield* fs.readFileString(path) : null;
  });

/** Runs the migration as if DFT_DATA_DIR were unset, then reads both folders. */
const migrate = (
  setup: (paths: AppPaths['Service']) => Effect.Effect<void, unknown, FileSystem.FileSystem>
) =>
  runTest(
    Effect.gen(function* () {
      const paths = yield* notOverridden;
      yield* setup(paths);
      const moved = yield* migrateAppDir().pipe(
        Effect.provide(Layer.succeed(AppPaths, AppPaths.of(paths)))
      );
      return {
        moved,
        app: yield* readProject(paths.appDir),
        legacy: yield* readProject(paths.legacyAppDir),
      };
    }).pipe(Effect.provide(BunServices.layer))
  );

describe('migrateAppDir', () => {
  test('moves the old folder to the new name', async () => {
    const result = await migrate((paths) => writeProject(paths.legacyAppDir, 'old'));
    expect(result).toEqual({ moved: true, app: 'old', legacy: null });
  });

  test('leaves both folders alone when the new one exists', async () => {
    const result = await migrate((paths) =>
      Effect.andThen(writeProject(paths.legacyAppDir, 'old'), writeProject(paths.appDir, 'new'))
    );
    expect(result).toEqual({ moved: false, app: 'new', legacy: 'old' });
  });

  test('does nothing when there is no old folder', async () => {
    const result = await migrate(() => Effect.void);
    expect(result).toEqual({ moved: false, app: null, legacy: null });
  });

  test('never moves the old folder when DFT_DATA_DIR picks the folder', async () => {
    const result = await runTest(
      Effect.gen(function* () {
        const paths = yield* AppPaths;
        yield* writeProject(paths.legacyAppDir, 'old');
        return { moved: yield* migrateAppDir(), legacy: yield* readProject(paths.legacyAppDir) };
      })
    );
    expect(result).toEqual({ moved: false, legacy: 'old' });
  });
});
