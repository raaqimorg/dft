import {
  Array as Arr,
  Context,
  Effect,
  FileSystem,
  Layer,
  Option,
  Order,
  Path,
  Schema,
} from 'effect';
import { StorageError } from '../errors';
import { AppPaths } from './paths';
import { ViewMode } from './schema';
import { writeFileAtomic } from './write-file';

export type AppConfig = {
  readonly viewMode: ViewMode;
  readonly lastOpenedProject?: string;
  /** How many times each project was opened, by project name. */
  readonly openCounts: Readonly<Record<string, number>>;
};

export const DEFAULT_CONFIG: AppConfig = { viewMode: 'zen', openCounts: {} };

const JsonObject = Schema.Record(Schema.String, Schema.Unknown);
const decodeJsonObject = Schema.decodeUnknownOption(Schema.fromJsonString(JsonObject));
const decodeObject = Schema.decodeUnknownOption(JsonObject);
const decodeViewMode = Schema.decodeUnknownOption(ViewMode);
const decodeString = Schema.decodeUnknownOption(Schema.String);
const isOpenCount = Schema.is(Schema.Int.check(Schema.isGreaterThan(0)));

/**
 * Reads `config.json` leniently: a missing file, bad JSON, or a bad field falls back to the default,
 * so a damaged config never stops dft from starting.
 */
export function parseConfig(text: string): AppConfig {
  const raw = decodeJsonObject(text).pipe(
    Option.getOrElse((): Readonly<Record<string, unknown>> => ({}))
  );
  const counts = decodeObject(raw['openCounts']).pipe(
    Option.getOrElse((): Readonly<Record<string, unknown>> => ({}))
  );
  const openCounts: Record<string, number> = {};
  for (const [name, count] of Object.entries(counts)) {
    if (isOpenCount(count)) openCounts[name] = count;
  }
  const lastOpenedProject = decodeString(raw['lastOpenedProject']);
  return {
    viewMode: decodeViewMode(raw['viewMode']).pipe(Option.getOrElse(() => DEFAULT_CONFIG.viewMode)),
    openCounts,
    ...(Option.isSome(lastOpenedProject) ? { lastOpenedProject: lastOpenedProject.value } : {}),
  };
}

const byOpensThenName = Order.combine(
  Order.mapInput(Order.flip(Order.Number), ([, count]: readonly [string, number]) => count),
  Order.mapInput(Order.String, ([name]: readonly [string, number]) => name)
);

/** Project names, most opened first; ties go to the first name alphabetically. */
export function rankByOpens(openCounts: Readonly<Record<string, number>>): ReadonlyArray<string> {
  return Arr.sort(Object.entries(openCounts), byOpensThenName).map(([name]) => name);
}

/** The settings in `config.json`: the view mode, the last project opened, and open counts. */
export class ConfigStore extends Context.Service<
  ConfigStore,
  {
    readonly load: Effect.Effect<AppConfig>;
    save(changes: Partial<AppConfig>): Effect.Effect<void, StorageError>;
    /** Counts one open of `name` and makes it the project a bare `dft` reopens. */
    recordOpen(name: string): Effect.Effect<void, StorageError>;
  }
>()('dft/data/ConfigStore') {
  static readonly layer = Layer.effect(
    ConfigStore,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const { configPath } = yield* AppPaths;

      const load = fs.readFileString(configPath).pipe(
        Effect.map(parseConfig),
        Effect.orElseSucceed(() => DEFAULT_CONFIG)
      );

      const save = Effect.fn('ConfigStore.save')(function* (changes: Partial<AppConfig>) {
        const merged: AppConfig = { ...(yield* load), ...changes };
        yield* writeFileAtomic(configPath, `${JSON.stringify(merged, null, 2)}\n`).pipe(
          Effect.provideService(FileSystem.FileSystem, fs),
          Effect.provideService(Path.Path, path),
          Effect.mapError((cause) => new StorageError({ action: 'write the config file', cause }))
        );
      });

      const recordOpen = Effect.fn('ConfigStore.recordOpen')(function* (name: string) {
        const { openCounts } = yield* load;
        yield* save({
          lastOpenedProject: name,
          // `hasOwn` keeps a project named `constructor` from reading Object's own method.
          openCounts: {
            ...openCounts,
            [name]: (Object.hasOwn(openCounts, name) ? (openCounts[name] ?? 0) : 0) + 1,
          },
        });
      });

      return ConfigStore.of({ load, save, recordOpen });
    })
  );
}
