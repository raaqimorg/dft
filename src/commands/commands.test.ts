import { describe, expect, test } from 'bun:test';
import { Effect, FileSystem, Layer, Option } from 'effect';
import { ConfigStore } from '../data/config';
import { AppPaths } from '../data/paths';
import { ProjectStore } from '../data/storage';
import { Cancelled } from '../errors';
import { TuiRenderer } from '../tui/app';
import {
  consoleOutput,
  fakeClipboard,
  fakeTerminal,
  runTest,
  storedProject,
  storedTask,
} from '../test-layers';
import { defaultCommand, findMostOpenedProject } from './default';
import { confirm, deleteCommand, isYes } from './delete';
import { describeUnreadable, formatProjectList, listCommand } from './list';
import { newCommand } from './new';
import { formatTree, treeCommand } from './tree';

const saveProject = (name: string, ...titles: ReadonlyArray<string>) =>
  ProjectStore.use((store) =>
    store.save(
      storedProject(
        titles.map((title) => storedTask(title)),
        name
      )
    )
  );

describe('newCommand', () => {
  test('creates the project in lowercase and says so', async () => {
    const result = await runTest(
      Effect.gen(function* () {
        yield* newCommand('Plan');
        return {
          output: yield* consoleOutput,
          project: yield* (yield* ProjectStore).load('plan'),
        };
      })
    );
    expect(result.output.log).toEqual(["Created project 'plan'"]);
    expect(result.project.root.children).toEqual([]);
  });

  test('fails with InvalidProjectName for a bad name', async () => {
    const error = await runTest(Effect.flip(newCommand('my project')));
    expect(error._tag).toBe('InvalidProjectName');
  });

  test('fails with ProjectAlreadyExists, ignoring case', async () => {
    const error = await runTest(
      Effect.gen(function* () {
        yield* newCommand('plan');
        return yield* Effect.flip(newCommand('PLAN'));
      })
    );
    expect(error._tag).toBe('ProjectAlreadyExists');
    expect(error.message).toBe("Project 'plan' already exists. Use 'dft open plan' to work on it.");
  });
});

describe('formatProjectList', () => {
  test('tells the user how to start when there are no projects', () => {
    expect(formatProjectList([])).toEqual(["No projects found. Create one with 'dft new <name>'"]);
  });

  test('lists each project with its task count', () => {
    expect(
      formatProjectList([
        { name: 'plan', taskCount: 1, createdAt: '' },
        { name: 'notes', taskCount: 3, createdAt: '' },
      ])
    ).toEqual(['Projects:', '  • plan (1 task)', '  • notes (3 tasks)']);
  });

  test('shows control characters in names as ?', () => {
    expect(formatProjectList([{ name: 'a\u001B[2Jb', taskCount: 0, createdAt: '' }])).toEqual([
      'Projects:',
      '  • a?[2Jb (0 tasks)',
    ]);
  });
});

describe('describeUnreadable', () => {
  test('shows control characters in the file name as ?', () => {
    expect(describeUnreadable('x\u001B]0;T\u0007')).toBe(
      "Cannot read project 'x?]0;T?'. Run 'dft tree x?]0;T?' to see why."
    );
  });
});

describe('listCommand', () => {
  test('prints the saved projects', async () => {
    const output = await runTest(
      Effect.gen(function* () {
        yield* saveProject('plan', 'a', 'b');
        yield* listCommand;
        return yield* consoleOutput;
      })
    );
    expect(output.log).toEqual(['Projects:', '  • plan (2 tasks)']);
  });

  test('names each project it cannot read on stderr', async () => {
    const output = await runTest(
      Effect.gen(function* () {
        yield* saveProject('plan', 'a');
        const fs = yield* FileSystem.FileSystem;
        yield* fs.writeFileString((yield* AppPaths).projectPath('broken'), '{');
        yield* listCommand;
        return yield* consoleOutput;
      })
    );
    expect(output.log).toEqual(['Projects:', '  • plan (1 task)']);
    expect(output.error).toEqual([
      "Cannot read project 'broken'. Run 'dft tree broken' to see why.",
    ]);
  });
});

describe('formatTree', () => {
  const root = storedProject([
    storedTask('Ship', [storedTask('Docs', [], 'done')]),
    storedTask('Test'),
  ]).root;

  test('indents subtasks and shows their status', () => {
    expect(formatTree(root, true)).toEqual(['[ ] Ship', '  [x] Docs', '[ ] Test']);
  });

  test('hides the markers without status', () => {
    expect(formatTree(root, false)).toEqual(['Ship', '  Docs', 'Test']);
  });

  test('shows control characters in titles as ? so they cannot drive the terminal', () => {
    const tricky = storedProject([
      storedTask('red \u001B[31mX\u001B[0m \u0007bell\ttab\nline\u009B'),
    ]);
    expect(formatTree(tricky.root, false)).toEqual(['red ?[31mX?[0m ?bell?tab?line?']);
  });

  test('keeps Arabic text and emoji', () => {
    const arabic = storedProject([storedTask('مهمة 🚀')]);
    expect(formatTree(arabic.root, false)).toEqual(['مهمة 🚀']);
  });
});

describe('treeCommand', () => {
  test('prints the project name, then its tasks', async () => {
    const output = await runTest(
      Effect.gen(function* () {
        yield* saveProject('plan', 'Ship');
        yield* treeCommand('PLAN', { status: true });
        return yield* consoleOutput;
      })
    );
    expect(output.log).toEqual(['plan', '  [ ] Ship']);
  });

  test('fails with ProjectNotFound for a missing project', async () => {
    const error = await runTest(Effect.flip(treeCommand('nope', { status: true })));
    expect(error._tag).toBe('ProjectNotFound');
  });
});

describe('isYes', () => {
  test('accepts y and yes in any case', () => {
    for (const answer of ['y', 'Y', 'yes', ' YES ']) expect(isYes(answer)).toBe(true);
  });

  test('treats anything else as no', () => {
    for (const answer of ['', 'n', 'no', 'yep']) expect(isYes(answer)).toBe(false);
  });
});

describe('confirm', () => {
  test('shows the question with the default and reads the answer', async () => {
    const shown: Array<string> = [];
    const answer = await Effect.runPromise(
      confirm('Delete?').pipe(Effect.provide(fakeTerminal('y', shown)))
    );
    expect(answer).toBe(true);
    expect(shown).toEqual(['Delete? (y/N): ']);
  });
});

/** Saves `plan`, runs `dft delete Plan` answering `answer`, and reports what happened. */
const runDelete = (answer: string, options: { yes: boolean }) =>
  runTest(
    Effect.gen(function* () {
      yield* saveProject('plan');
      const result = yield* Effect.exit(deleteCommand('Plan', options));
      return {
        result,
        exists: yield* (yield* ProjectStore).exists('plan'),
        output: yield* consoleOutput,
      };
    }).pipe(Effect.provide(fakeTerminal(answer)))
  );

describe('deleteCommand', () => {
  test('deletes after a yes', async () => {
    const { exists, output } = await runDelete('y', { yes: false });
    expect(exists).toBe(false);
    expect(output.log).toEqual(["Deleted project 'plan'"]);
  });

  test('fails with Cancelled and keeps the project after a no', async () => {
    const { result, exists } = await runDelete('', { yes: false });
    expect(exists).toBe(true);
    expect(result).toMatchObject({ _tag: 'Failure' });
    expect(String(result)).toContain(new Cancelled()._tag);
  });

  test('skips the question with --yes', async () => {
    const { exists } = await runDelete('n', { yes: true });
    expect(exists).toBe(false);
  });

  test('fails with ProjectNotFound before asking', async () => {
    const shown: Array<string> = [];
    const error = await runTest(
      Effect.flip(deleteCommand('nope', { yes: false })).pipe(
        Effect.provide(fakeTerminal('y', shown))
      )
    );
    expect(error._tag).toBe('ProjectNotFound');
    expect(shown).toEqual([]);
  });
});

describe('findMostOpenedProject', () => {
  test('picks the existing project opened most often', async () => {
    const found = await runTest(
      Effect.gen(function* () {
        yield* saveProject('plan');
        yield* saveProject('notes');
        const config = yield* ConfigStore;
        yield* config.recordOpen('plan');
        yield* config.recordOpen('notes');
        yield* config.recordOpen('notes');
        return yield* findMostOpenedProject;
      })
    );
    expect(found).toEqual(Option.some('notes'));
  });

  test('ignores counts for projects that no longer exist', async () => {
    const found = await runTest(
      Effect.gen(function* () {
        yield* saveProject('plan');
        const config = yield* ConfigStore;
        yield* config.recordOpen('plan');
        yield* config.recordOpen('gone');
        yield* config.recordOpen('gone');
        return yield* findMostOpenedProject;
      })
    );
    expect(found).toEqual(Option.some('plan'));
  });

  test('is None without counts', async () => {
    expect(await runTest(findMostOpenedProject)).toEqual(Option.none());
  });
});

// The default command opens the screen when a project exists; tui/app.test.ts covers that path.
describe('defaultCommand', () => {
  test('lists projects when none was opened before', async () => {
    const noScreen = Layer.mergeAll(
      fakeClipboard([]),
      Layer.succeed(TuiRenderer, TuiRenderer.of({ create: Effect.die('no screen in this test') }))
    );
    const output = await runTest(
      Effect.gen(function* () {
        yield* defaultCommand.pipe(Effect.provide(noScreen));
        return yield* consoleOutput;
      })
    );
    expect(output.log).toEqual(["No projects found. Create one with 'dft new <name>'"]);
  });
});
