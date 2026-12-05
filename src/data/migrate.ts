import { Effect, FileSystem } from 'effect';
import { StorageError } from '../errors';
import { AppPaths } from './paths';

/**
 * Renames dft 1 and 2's `depthfirst` folder to dft 3's folder, once.
 * Returns true when it moved the folder. Never overwrites an existing new folder,
 * and never runs when `DFT_DATA_DIR` picks the folder.
 */
export const migrateAppDir = Effect.fn('migrateAppDir')(function* () {
  const fs = yield* FileSystem.FileSystem;
  const paths = yield* AppPaths;
  const isDirectory = (path: string) =>
    fs.stat(path).pipe(
      Effect.map((info) => info.type === 'Directory'),
      Effect.orElseSucceed(() => false)
    );

  if (paths.isOverridden) return false;
  if ((yield* isDirectory(paths.appDir)) || !(yield* isDirectory(paths.legacyAppDir))) return false;
  yield* fs
    .rename(paths.legacyAppDir, paths.appDir)
    .pipe(
      Effect.mapError((cause) => new StorageError({ action: 'move the old data folder', cause }))
    );
  return true;
});
