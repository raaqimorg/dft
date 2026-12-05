import { describe, expect, test } from 'bun:test';
import { Effect, FileSystem } from 'effect';
import { runTest } from '../test-layers';
import { AppPaths } from './paths';
import { writeFileAtomic, writeFileExclusive } from './write-file';

describe('writeFileAtomic', () => {
  test('creates missing folders and writes the text', async () => {
    const text = await runTest(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = `${(yield* AppPaths).appDir}/a/b/file.txt`;
        yield* writeFileAtomic(path, 'hello');
        return yield* fs.readFileString(path);
      })
    );
    expect(text).toBe('hello');
  });

  test('replaces an existing file and leaves no temporary file', async () => {
    const [text, tempExists] = await runTest(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = `${(yield* AppPaths).appDir}/file.txt`;
        yield* writeFileAtomic(path, 'old');
        yield* writeFileAtomic(path, 'new');
        return [
          yield* fs.readFileString(path),
          yield* fs.readDirectory(path.slice(0, path.lastIndexOf('/'))),
        ] as const;
      })
    );
    expect(text).toBe('new');
    expect(tempExists).toEqual(['file.txt']);
  });

  test('removes the temporary file when the rename fails', async () => {
    const [failed, tempExists] = await runTest(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = `${(yield* AppPaths).appDir}/target`;
        // A folder with content at the target makes the rename fail.
        yield* fs.makeDirectory(`${path}/inside`, { recursive: true });
        const result = yield* Effect.exit(writeFileAtomic(path, 'text'));
        return [
          result._tag === 'Failure',
          yield* fs.readDirectory(path.slice(0, path.lastIndexOf('/'))),
        ] as const;
      })
    );
    expect(failed).toBe(true);
    expect(tempExists).toEqual(['target']);
  });

  test('lets parallel writes to one file all succeed, each with its own temporary file', async () => {
    const [results, text, files] = await runTest(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = `${(yield* AppPaths).appDir}/file.txt`;
        const texts = Array.from({ length: 30 }, (_, index) => `text ${index}`);
        const writes = yield* Effect.forEach(
          texts,
          (content) => Effect.exit(writeFileAtomic(path, content)),
          {
            concurrency: 'unbounded',
          }
        );
        return [
          writes.map((exit) => exit._tag),
          yield* fs.readFileString(path),
          yield* fs.readDirectory(path.slice(0, path.lastIndexOf('/'))),
        ] as const;
      })
    );
    expect(new Set(results)).toEqual(new Set(['Success']));
    expect(text).toStartWith('text ');
    expect(files).toEqual(['file.txt']);
  });
});

describe('writeFileExclusive', () => {
  test('writes a new file and leaves no temporary file', async () => {
    const [text, files] = await runTest(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = `${(yield* AppPaths).appDir}/new/file.txt`;
        yield* writeFileExclusive(path, 'hello');
        return [
          yield* fs.readFileString(path),
          yield* fs.readDirectory(path.slice(0, path.lastIndexOf('/'))),
        ] as const;
      })
    );
    expect(text).toBe('hello');
    expect(files).toEqual(['file.txt']);
  });

  test('fails with AlreadyExists and keeps the existing file', async () => {
    const [reason, text, files] = await runTest(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = `${(yield* AppPaths).appDir}/file.txt`;
        yield* writeFileAtomic(path, 'first');
        const error = yield* Effect.flip(writeFileExclusive(path, 'second'));
        return [
          error.reason._tag,
          yield* fs.readFileString(path),
          yield* fs.readDirectory(path.slice(0, path.lastIndexOf('/'))),
        ] as const;
      })
    );
    expect(reason).toBe('AlreadyExists');
    expect(text).toBe('first');
    expect(files).toEqual(['file.txt']);
  });
});
