# dft agent guide

dft is a terminal task manager for Bun, written with [Effect](https://effect.website) 4: a CLI (`effect/cli`) and an interactive screen (`@opentui/core`) over one JSON file per project. Read `node_modules/effect/AGENTS.md` before writing Effect code.

## Layout

- `src/cli.ts`: the entry point and the `dft` binary. Builds the commands, provides the layers, and turns each failure into a message and an exit code. `src/command-names.ts` holds the commands, their aliases, and `normalizeArgs`.
- `src/errors.ts`: every failure, as a `Schema.TaggedError`. `src/commands/exit-codes.ts` maps each one to its exit code.
- `src/commands/`: one Effect per command. Each fails with a tagged error and prints through `Console`; only `cli.ts` exits the process.
- `src/data/`: the project file schema (`schema.ts`), the immutable task tree (`nodes.ts`), validation, and the services: `AppPaths` (folders), `ProjectStore` (project files), `ConfigStore` (settings), plus `migrate.ts`, the one-time move from the old `depthfirst` folder. No terminal code.
- `src/tui/`: the interactive screen. `reducer.ts` turns each message (a key, a paste, a finished action) into the next state and the actions to run; it, `state.ts`, `navigation.ts`, `render.ts`, and `text-input.ts` are pure. `app.ts` runs the reducer on opentui; `clipboard.ts` is the `Clipboard` service.
- `src/test-layers.ts`: test layers (a temporary data folder, a recording console, fake clipboard, terminal, and HTTP client) and task builders.

## Commands

```bash
bun run ci      # format check, lint, types, tests: the gate CI runs
bun test        # tests only
DFT_DATA_DIR=/tmp/dft bun src/cli.ts list   # run against a throwaway folder
```

## Rules

- Keep the project file format readable by dft 1 and 2. A new field is optional; an existing field keeps its name and meaning.
- Never run the CLI against the real data folder in a test or a check; set `DFT_DATA_DIR`. `src/test-setup.ts` sets it for every `bun test` run; never unset it without restoring it.
- In tests, provide folders through layers: `runTest` from `src/test-layers.ts` gives each test its own temporary folder. Never redirect `HOME`; Bun's `os.homedir()` ignores it, so the real folders stay reachable.
- New behavior and bug fixes come with a test in the matching `*.test.ts`. Put logic in a pure module or a service so it can be tested, and keep `app.ts` to wiring. Screen behavior goes in `reducer.ts`; `app.test.ts` drives the real screen through opentui's test renderer.
- Follow Effect's conventions: services as `Context.Service` with a static `layer`, failures as `Schema.TaggedError`, parsing with `Schema`, `Option` instead of `null`, and `Effect.fn` for functions that return an Effect.
- Prefer Bun and Node built-ins and the existing dependencies over new ones.
- Never publish to npm, tag, or push unless the user asks for that release.
- Update `README.md` when a command, key, or file location changes, and add a line to `CHANGELOG.md`.
