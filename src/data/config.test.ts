import { describe, expect, test } from 'bun:test';
import { Effect, FileSystem } from 'effect';
import { runTest, storedProject as project } from '../test-layers';
import { ConfigStore, DEFAULT_CONFIG, parseConfig, rankByOpens } from './config';
import { AppPaths } from './paths';
import { ProjectStore } from './storage';

describe('parseConfig', () => {
  test('reads every field', () => {
    const text = JSON.stringify({
      viewMode: 'list',
      lastOpenedProject: 'plan',
      openCounts: { plan: 3 },
    });
    expect(parseConfig(text)).toEqual({
      viewMode: 'list',
      lastOpenedProject: 'plan',
      openCounts: { plan: 3 },
    });
  });

  test('falls back to the default for bad JSON or a non-object', () => {
    expect(parseConfig('{')).toEqual(DEFAULT_CONFIG);
    expect(parseConfig('[1,2]')).toEqual(DEFAULT_CONFIG);
    expect(parseConfig('"zen"')).toEqual(DEFAULT_CONFIG);
  });

  test('falls back field by field', () => {
    expect(parseConfig(JSON.stringify({ viewMode: 'grid', lastOpenedProject: 4 }))).toEqual(
      DEFAULT_CONFIG
    );
  });

  test('keeps only positive whole open counts', () => {
    const text = JSON.stringify({ openCounts: { a: 2, b: 0, c: -1, d: 1.5, e: 'x' } });
    expect(parseConfig(text).openCounts).toEqual({ a: 2 });
  });
});

describe('rankByOpens', () => {
  test('puts the most opened first, then names alphabetically', () => {
    expect(rankByOpens({ b: 2, c: 5, a: 2 })).toEqual(['c', 'a', 'b']);
  });

  test('is empty without counts', () => {
    expect(rankByOpens({})).toEqual([]);
  });
});

describe('ConfigStore', () => {
  test('loads the default when there is no config file', async () => {
    expect(await runTest(ConfigStore.use((store) => store.load))).toEqual(DEFAULT_CONFIG);
  });

  test('saves changes on top of what is there', async () => {
    const loaded = await runTest(
      Effect.gen(function* () {
        const store = yield* ConfigStore;
        yield* store.save({ viewMode: 'list' });
        yield* store.save({ lastOpenedProject: 'plan' });
        return yield* store.load;
      })
    );
    expect(loaded).toEqual({ viewMode: 'list', lastOpenedProject: 'plan', openCounts: {} });
  });

  test('writes readable JSON ending in a newline', async () => {
    const text = await runTest(
      Effect.gen(function* () {
        yield* (yield* ConfigStore).save({ viewMode: 'list' });
        const fs = yield* FileSystem.FileSystem;
        return yield* fs.readFileString((yield* AppPaths).configPath);
      })
    );
    expect(text).toBe(`${JSON.stringify({ viewMode: 'list', openCounts: {} }, null, 2)}\n`);
  });

  test('recordOpen counts opens and remembers the last project', async () => {
    const loaded = await runTest(
      Effect.gen(function* () {
        const store = yield* ConfigStore;
        yield* store.recordOpen('plan');
        yield* store.recordOpen('notes');
        yield* store.recordOpen('plan');
        return yield* store.load;
      })
    );
    expect(loaded.lastOpenedProject).toBe('plan');
    expect(loaded.openCounts).toEqual({ plan: 2, notes: 1 });
  });

  test('recordOpen counts a project named after an Object method', async () => {
    const loaded = await runTest(
      Effect.gen(function* () {
        const store = yield* ConfigStore;
        yield* store.recordOpen('constructor');
        yield* store.recordOpen('constructor');
        yield* store.recordOpen('tostring');
        return yield* store.load;
      })
    );
    expect(loaded.openCounts).toEqual({ constructor: 2, tostring: 1 });
  });

  test('recordOpen leaves the project file untouched', async () => {
    const [before, after] = await runTest(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = (yield* AppPaths).projectPath('plan');
        yield* (yield* ProjectStore).save(project([]));
        const text = yield* fs.readFileString(path);
        yield* (yield* ConfigStore).recordOpen('plan');
        return [text, yield* fs.readFileString(path)];
      })
    );
    expect(after).toBe(before);
  });

  test('fails with StorageError when the config cannot be written', async () => {
    const error = await runTest(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        // A file where the app folder should be makes every write under it fail.
        yield* fs.writeFileString((yield* AppPaths).appDir, 'not a folder');
        return yield* Effect.flip((yield* ConfigStore).save({ viewMode: 'list' }));
      })
    );
    expect(error._tag).toBe('StorageError');
    expect(error.message).toStartWith('Cannot write the config file:');
  });
});
