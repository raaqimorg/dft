import { describe, expect, test } from 'bun:test';
import { BunServices } from '@effect/platform-bun';
import { ConfigProvider, Effect, Layer, Option, Path } from 'effect';
import { AppPaths, type DataDirInputs, resolveDataDir } from './paths';

const posix = Effect.runSync(
  Effect.gen(function* () {
    return yield* Path.Path;
  }).pipe(Effect.provide(Path.layer))
);

function inputs(overrides: Partial<DataDirInputs>): DataDirInputs {
  return {
    os: 'linux',
    home: '/home/me',
    appData: Option.none(),
    xdgDataHome: Option.none(),
    ...overrides,
  };
}

describe('resolveDataDir', () => {
  test('uses Application Support on macOS', () => {
    expect(resolveDataDir(posix, inputs({ os: 'darwin', home: '/Users/me' }))).toBe(
      '/Users/me/Library/Application Support'
    );
  });

  test('uses APPDATA on Windows, else AppData/Roaming', () => {
    expect(resolveDataDir(posix, inputs({ os: 'win32', appData: Option.some('C:/AD') }))).toBe(
      'C:/AD'
    );
    expect(resolveDataDir(posix, inputs({ os: 'win32' }))).toBe('/home/me/AppData/Roaming');
  });

  test('uses XDG_DATA_HOME on Linux, else ~/.local/share', () => {
    expect(resolveDataDir(posix, inputs({ xdgDataHome: Option.some('/xdg') }))).toBe('/xdg');
    expect(resolveDataDir(posix, inputs({}))).toBe('/home/me/.local/share');
  });
});

/** The live AppPaths with `env` as the only environment variables. */
function pathsWith(env: Record<string, string>) {
  return Effect.runPromise(
    Effect.gen(function* () {
      return yield* AppPaths;
    }).pipe(
      Effect.provide(
        AppPaths.layer.pipe(
          Layer.provide(BunServices.layer),
          Layer.provide(ConfigProvider.layer(ConfigProvider.fromEnv({ env })))
        )
      )
    )
  );
}

describe('AppPaths.layer', () => {
  test('uses DFT_DATA_DIR and marks the folder as overridden', async () => {
    const paths = await pathsWith({ DFT_DATA_DIR: '/tmp/dft-x' });
    expect(paths.appDir).toBe('/tmp/dft-x');
    expect(paths.isOverridden).toBe(true);
    expect(paths.configPath).toBe('/tmp/dft-x/config.json');
    expect(paths.projectsDir).toBe('/tmp/dft-x/projects');
  });

  test('names the app folder dft and the old one depthfirst when DFT_DATA_DIR is unset', async () => {
    const paths = await pathsWith({ XDG_DATA_HOME: '/xdg' });
    expect(paths.isOverridden).toBe(false);
    expect(paths.appDir.endsWith('/dft')).toBe(true);
    expect(paths.legacyAppDir.endsWith('/depthfirst')).toBe(true);
    expect(posix.dirname(paths.appDir)).toBe(posix.dirname(paths.legacyAppDir));
  });

  test('treats an empty DFT_DATA_DIR as unset', async () => {
    const paths = await pathsWith({ DFT_DATA_DIR: '' });
    expect(paths.isOverridden).toBe(false);
  });
});

describe('projectPath', () => {
  test('lowercases the name and adds .json', async () => {
    const paths = await pathsWith({ DFT_DATA_DIR: '/d' });
    expect(paths.projectPath('MyProject')).toBe('/d/projects/myproject.json');
  });
});
