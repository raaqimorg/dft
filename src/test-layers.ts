import { BunServices } from '@effect/platform-bun';
import { Effect, type Exit, FileSystem, Layer, Path, Terminal } from 'effect';
import { HttpClient, HttpClientResponse } from 'effect/http';
import { TestConsole } from 'effect/testing';
import { ConfigStore } from './data/config';
import { AppPaths } from './data/paths';
import type { Node, Project } from './data/schema';
import { ProjectStore } from './data/storage';
import { Clipboard } from './tui/clipboard';

/** Every test gets a new empty folder; `dft` inside it is the app folder and `depthfirst` the old one. */
export const TempAppPaths = Layer.unwrap(
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const base = yield* fs.makeTempDirectoryScoped({ prefix: 'dft-test-' });
    return AppPaths.layerAt(path.join(base, 'dft'));
  })
).pipe(Layer.orDie);

/** A clipboard that records what it copied and answers `ok`. */
export function fakeClipboard(copied: Array<string>, ok = true): Layer.Layer<Clipboard> {
  return Layer.succeed(
    Clipboard,
    Clipboard.of({
      copy: (text) =>
        Effect.sync(() => {
          copied.push(text);
          return ok;
        }),
    })
  );
}

/** A terminal that answers every question with `answer` and records what was shown. */
export function fakeTerminal(
  answer: string,
  shown: Array<string> = []
): Layer.Layer<Terminal.Terminal> {
  return Layer.succeed(
    Terminal.Terminal,
    Terminal.make({
      columns: Effect.succeed(80),
      rows: Effect.succeed(24),
      size: Effect.die('unused'),
      readInput: Effect.die('unused'),
      readLine: Effect.succeed(answer),
      display: (text) =>
        Effect.sync(() => {
          shown.push(text);
        }),
    })
  );
}

/** An HTTP client that answers every request with `body` and `status`. */
export function fakeHttp(body: string, status = 200): Layer.Layer<HttpClient.HttpClient> {
  return Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make((request) =>
      Effect.succeed(HttpClientResponse.fromWeb(request, new Response(body, { status })))
    )
  );
}

/** The data services on a temporary folder, Bun's platform services, and a console that records output. */
export const TestLayer = Layer.mergeAll(ProjectStore.layer, ConfigStore.layer).pipe(
  Layer.provideMerge(TempAppPaths),
  Layer.provideMerge(Layer.mergeAll(BunServices.layer, TestConsole.layer))
);

export type TestServices = Layer.Success<typeof TestLayer>;

/** Runs `effect` with {@link TestLayer}, in its own temporary folder. */
export function runTest<A, E>(effect: Effect.Effect<A, E, TestServices>): Promise<A> {
  return Effect.runPromise(Effect.provide(effect, TestLayer));
}

/** Like {@link runTest}, but resolves with the exit, so a test can check a failure. */
export function runTestExit<A, E>(
  effect: Effect.Effect<A, E, TestServices>
): Promise<Exit.Exit<A, E>> {
  return Effect.runPromiseExit(Effect.provide(effect, TestLayer));
}

/** The lines written with `Console.log` and `Console.error` so far. */
export const consoleOutput = Effect.gen(function* () {
  return {
    log: (yield* TestConsole.logLines).map(String),
    error: (yield* TestConsole.errorLines).map(String),
  };
});

const NOW = '2026-01-01T00:00:00.000Z';

/** A task whose id and title are both `id`. */
export function task(
  id: string,
  children: ReadonlyArray<Node> = [],
  status: Node['status'] = 'open'
): Node {
  return { id, title: id, status, children, created_at: NOW, completed_at: null };
}

/** A task with a real UUID, as the project file requires. */
export function storedTask(
  title: string,
  children: ReadonlyArray<Node> = [],
  status: Node['status'] = 'open'
): Node {
  return { ...task(title, children, status), id: crypto.randomUUID() };
}

/** A project that can be saved: every task, the root included, has a real UUID. */
export function storedProject(children: ReadonlyArray<Node>, name = 'plan'): Project {
  return {
    ...project(children, name),
    root: { ...task('root', children), id: crypto.randomUUID() },
  };
}

/** A project named `name` whose root holds `children`. Its ids are short, so it cannot be saved. */
export function project(children: ReadonlyArray<Node>, name = 'plan'): Project {
  return {
    project_name: name,
    version: '1.0.0',
    created_at: NOW,
    modified_at: NOW,
    root: task('root', children),
  };
}
