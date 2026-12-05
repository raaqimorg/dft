import { Effect, FileSystem, Path } from 'effect';

/** A temporary file next to `path`, unique to this write, so parallel writes never share one. */
const tempPathFor = (path: string) => `${path}.${crypto.randomUUID()}.tmp`;

/** Writes through a temporary file and a rename, so a crash never leaves half a file. */
export const writeFileAtomic = Effect.fn('writeFileAtomic')(function* (path: string, text: string) {
  const fs = yield* FileSystem.FileSystem;
  const paths = yield* Path.Path;
  const tempPath = tempPathFor(path);
  yield* fs.makeDirectory(paths.dirname(path), { recursive: true });
  yield* fs.writeFileString(tempPath, text).pipe(
    Effect.andThen(fs.rename(tempPath, path)),
    Effect.tapError(() => fs.remove(tempPath, { force: true }).pipe(Effect.ignore))
  );
});

/**
 * Writes a file that must not exist yet, failing with an `AlreadyExists` PlatformError if it does.
 * A hard link from a full temporary file puts the whole file in place in one step, and the link
 * fails when another process got there first, so two creates never both succeed.
 */
export const writeFileExclusive = Effect.fn('writeFileExclusive')(function* (
  path: string,
  text: string
) {
  const fs = yield* FileSystem.FileSystem;
  const paths = yield* Path.Path;
  const tempPath = tempPathFor(path);
  yield* fs.makeDirectory(paths.dirname(path), { recursive: true });
  yield* fs
    .writeFileString(tempPath, text)
    .pipe(
      Effect.andThen(fs.link(tempPath, path)),
      Effect.ensuring(fs.remove(tempPath, { force: true }).pipe(Effect.ignore))
    );
});
