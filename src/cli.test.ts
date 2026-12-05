import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Effect, FileSystem, Layer } from 'effect';
import packageJson from '../package.json' with { type: 'json' };
import { main } from './cli';
import { AppPaths } from './data/paths';
import { ProjectStore } from './data/storage';
import {
  consoleOutput,
  fakeClipboard,
  fakeHttp,
  fakeTerminal,
  runTest,
  storedProject,
} from './test-layers';
import { TuiRenderer } from './tui/app';

/** The services `main` needs beyond the test layer. The screen dies if a test reaches it. */
const extras = (answer = 'n') =>
  Layer.mergeAll(
    fakeClipboard([]),
    fakeHttp('{}', 404),
    fakeTerminal(answer),
    Layer.succeed(TuiRenderer, TuiRenderer.of({ create: Effect.die(new Error('no screen')) }))
  );

/** Runs `dft <args>` in-process and returns the exit code and output. */
const dft = (
  args: ReadonlyArray<string>,
  setup: Effect.Effect<void, unknown, ProjectStore | AppPaths | FileSystem.FileSystem> = Effect.void
) =>
  runTest(
    Effect.gen(function* () {
      yield* Effect.orDie(setup);
      const code = yield* main(args);
      return { code, ...(yield* consoleOutput) };
    }).pipe(Effect.provide(extras()))
  );

const savePlan = ProjectStore.use((store) => store.save(storedProject([])));

/** Runs `dft <args>` as if DFT_DATA_DIR were unset, with an old `depthfirst` folder beside the app folder. */
const dftWithOldFolder = (args: ReadonlyArray<string>) =>
  runTest(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const paths = AppPaths.of({ ...(yield* AppPaths), isOverridden: false });
      yield* Effect.orDie(fs.makeDirectory(`${paths.legacyAppDir}/projects`, { recursive: true }));
      const code = yield* main(args).pipe(Effect.provideService(AppPaths, paths));
      const oldFolderKept = yield* Effect.orDie(fs.exists(paths.legacyAppDir));
      return { code, oldFolderKept, ...(yield* consoleOutput) };
    }).pipe(Effect.provide(extras()))
  );

describe('main', () => {
  test('lists projects when run bare with none to open', async () => {
    expect(await dft([])).toMatchObject({
      code: 0,
      log: ["No projects found. Create one with 'dft new <name>'"],
    });
  });

  test('creates a project', async () => {
    expect(await dft(['new', 'plan'])).toMatchObject({ code: 0, log: ["Created project 'plan'"] });
  });

  test('reports each failure on stderr with its exit code', async () => {
    expect(await dft(['new', 'my project'])).toMatchObject({
      code: 2,
      error: ['Project name can only contain letters, numbers, hyphens, and underscores.'],
    });
    expect(await dft(['tree', 'nope'])).toMatchObject({ code: 3 });
    expect(await dft(['new', 'plan'], savePlan)).toMatchObject({ code: 4 });
    expect(await dft(['update'])).toMatchObject({
      code: 8,
      error: ['Cannot check for updates: npm has no published version of dft.'],
    });
  });

  test('reports a corrupted project with exit code 5', async () => {
    const corrupt = Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const paths = yield* AppPaths;
      yield* fs.makeDirectory(paths.projectsDir, { recursive: true });
      yield* fs.writeFileString(paths.projectPath('plan'), '{');
    });
    expect(await dft(['tree', 'plan'], corrupt)).toMatchObject({ code: 5 });
  });

  test('prints Cancelled on stdout with exit code 6', async () => {
    expect(await dft(['delete', 'plan'], savePlan)).toMatchObject({ code: 6, log: ['Cancelled.'] });
  });

  test('accepts aliases and flags', async () => {
    expect(await dft(['rm', 'plan', '-y'], savePlan)).toMatchObject({
      code: 0,
      log: ["Deleted project 'plan'"],
    });
    expect(await dft(['view', 'plan', '--no-status'], savePlan)).toMatchObject({
      code: 0,
      log: ['plan'],
    });
  });

  test('exits with 1 for a command-line mistake', async () => {
    expect((await dft(['tree', 'plan', '--bad'], savePlan)).code).toBe(1);
    expect((await dft(['tree'])).code).toBe(1);
  });

  test('reports an unexpected crash as Error: with exit code 1', async () => {
    expect(await dft(['plan'], savePlan)).toMatchObject({ code: 1, error: ['Error: no screen'] });
  });

  test('leaves the old data folder alone for commands that do not touch projects', async () => {
    const runs = [['--version'], ['--help'], ['help', 'tree'], ['update'], ['tree']];
    const results = await Promise.all(runs.map((args) => dftWithOldFolder(args)));
    expect(results.map((result) => result.oldFolderKept)).toEqual(runs.map(() => true));
    for (const result of results) expect(result.error.join('\n')).not.toContain('Moved');
  });

  test('moves the old data folder before a command that reads projects', async () => {
    const result = await dftWithOldFolder(['list']);
    expect(result.code).toBe(0);
    expect(result.oldFolderKept).toBe(false);
    expect(result.error[0]).toStartWith('Moved your projects to ');
  });

  test('prints the version', async () => {
    const result = await dft(['--version']);
    expect(result.code).toBe(0);
    expect(result.log.join('\n')).toContain(packageJson.version);
  });
});

describe('the dft binary', () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'dft-cli-'));
  afterAll(() => {
    rmSync(dataDir, { recursive: true, force: true });
  });

  function run(...args: ReadonlyArray<string>) {
    const result = Bun.spawnSync(['bun', join(import.meta.dir, 'cli.ts'), ...args], {
      env: { ...process.env, DFT_DATA_DIR: dataDir },
      stdin: 'ignore',
      // A command that waits for input it can never get fails the test instead of hanging it.
      timeout: 10_000,
    });
    return {
      code: result.exitCode,
      stdout: result.stdout.toString(),
      stderr: result.stderr.toString(),
    };
  }

  test('creates, lists, prints, and deletes a project, with the documented exit codes', () => {
    expect(run('new', 'plan')).toEqual({ code: 0, stdout: "Created project 'plan'\n", stderr: '' });
    expect(run('new', 'plan').code).toBe(4);
    expect(run('ls').stdout).toBe('Projects:\n  • plan (0 tasks)\n');
    expect(run('tree', 'plan').stdout).toBe('plan\n');
    expect(run('tree', 'nope')).toEqual({
      code: 3,
      stdout: '',
      stderr: "Project 'nope' not found. Use 'dft list' to see available projects.\n",
    });
    expect(run('delete', 'plan').code).toBe(6);
    expect(run('delete', 'plan', '--yes').code).toBe(0);
    expect(run('list').stdout).toBe("No projects found. Create one with 'dft new <name>'\n");
    // Starting Bun eight times takes several seconds, more when the whole suite runs.
  }, 30_000);

  test('fails with exit code 9 instead of waiting when there is no terminal', () => {
    run('new', 'solo');
    expect(run('open', 'solo')).toEqual({
      code: 9,
      stdout: '',
      stderr:
        "The interactive screen needs a terminal. To print a project's tasks, run 'dft tree <name>'.\n",
    });
  }, 30_000);

  /** Starts `dft delete` on a pipe it never closes, waits for the prompt, then sends `signal`. */
  async function stopAtPrompt(signal: 'SIGINT' | 'SIGTERM') {
    run('new', 'held');
    const child = Bun.spawn(['bun', join(import.meta.dir, 'cli.ts'), 'delete', 'held'], {
      env: { ...process.env, DFT_DATA_DIR: dataDir },
      stdin: 'pipe',
      stdout: 'pipe',
    });
    const reader = child.stdout.getReader();
    let shown = '';
    while (!shown.includes('(y/N)')) {
      // oxlint-disable-next-line no-await-in-loop -- reads the prompt as it arrives
      const { value, done } = await reader.read();
      if (done) break;
      shown += new TextDecoder().decode(value);
    }
    child.kill(signal);
    return child.exited;
  }

  test('exits with 130 on SIGINT and 143 on SIGTERM, as shells report a signal', async () => {
    expect(await stopAtPrompt('SIGINT')).toBe(130);
    expect(await stopAtPrompt('SIGTERM')).toBe(143);
    expect(run('tree', 'held').code).toBe(0);
  }, 30_000);

  test('shows help with every command', () => {
    const { code, stdout } = run('--help');
    expect(code).toBe(0);
    for (const name of ['new', 'list', 'open', 'tree', 'delete', 'update'])
      expect(stdout).toContain(name);
  });
});
