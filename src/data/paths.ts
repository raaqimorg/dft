import { homedir, platform } from 'node:os';
import { Config, Context, Effect, Layer, Option, Path } from 'effect';

/** What decides where the data folder is: the operating system, the home folder, and the environment. */
export type DataDirInputs = {
  readonly os: NodeJS.Platform;
  readonly home: string;
  readonly appData: Option.Option<string>;
  readonly xdgDataHome: Option.Option<string>;
};

/** The operating system's folder for per-user app data. */
export function resolveDataDir(path: Path.Path, inputs: DataDirInputs): string {
  if (inputs.os === 'darwin') return path.join(inputs.home, 'Library', 'Application Support');
  if (inputs.os === 'win32') {
    return Option.getOrElse(inputs.appData, () => path.join(inputs.home, 'AppData', 'Roaming'));
  }
  return Option.getOrElse(inputs.xdgDataHome, () => path.join(inputs.home, '.local', 'share'));
}

/** An environment variable, treating an empty one as unset. */
function nonEmptyEnv(name: string): Config.Config<Option.Option<string>> {
  return Config.option(Config.String(name)).pipe(
    Config.map(Option.filter((value: string) => value !== ''))
  );
}

/** dft's folders. Every file path dft reads or writes comes from here. */
export class AppPaths extends Context.Service<
  AppPaths,
  {
    /** dft's own folder. */
    readonly appDir: string;
    /** Where dft 1 and 2 kept their data. */
    readonly legacyAppDir: string;
    /** True when `DFT_DATA_DIR` picked the folder, so the old folder is never moved there. */
    readonly isOverridden: boolean;
    readonly configPath: string;
    readonly projectsDir: string;
    projectPath(name: string): string;
  }
>()('dft/data/AppPaths') {
  /** Builds the folders from `appDir`, the folder that holds `config.json` and `projects`. */
  static readonly make = (
    path: Path.Path,
    options: { appDir: string; legacyAppDir: string; isOverridden: boolean }
  ): AppPaths['Service'] => {
    const projectsDir = path.join(options.appDir, 'projects');
    return AppPaths.of({
      ...options,
      configPath: path.join(options.appDir, 'config.json'),
      projectsDir,
      projectPath: (name) => path.join(projectsDir, `${name.toLowerCase()}.json`),
    });
  };

  /** `DFT_DATA_DIR` when set, otherwise `dft` in the operating system's data folder. */
  static readonly layer = Layer.effect(
    AppPaths,
    Effect.gen(function* () {
      const path = yield* Path.Path;
      const override = yield* nonEmptyEnv('DFT_DATA_DIR');
      const dataDir = resolveDataDir(path, {
        os: platform(),
        home: homedir(),
        appData: yield* nonEmptyEnv('APPDATA'),
        xdgDataHome: yield* nonEmptyEnv('XDG_DATA_HOME'),
      });
      return AppPaths.make(path, {
        appDir: Option.getOrElse(override, () => path.join(dataDir, 'dft')),
        legacyAppDir: path.join(dataDir, 'depthfirst'),
        isOverridden: Option.isSome(override),
      });
    })
  );

  /** Puts every file under `appDir`, for tests. The old folder is `depthfirst` next to it. */
  static readonly layerAt = (appDir: string) =>
    Layer.effect(
      AppPaths,
      Effect.gen(function* () {
        const path = yield* Path.Path;
        return AppPaths.make(path, {
          appDir,
          legacyAppDir: path.join(path.dirname(appDir), 'depthfirst'),
          isOverridden: true,
        });
      })
    );
}
