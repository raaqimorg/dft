import { Console, Effect, Option, Result, Schema, SemVer } from 'effect';
import { HttpClient, HttpClientResponse } from 'effect/http';
import { isHttpClientError } from 'effect/http/HttpClientError';
import packageJson from '../../package.json' with { type: 'json' };
import { NetworkError } from '../errors';

export const VERSION = packageJson.version;
export const LATEST_URL = `https://registry.npmjs.org/${packageJson.name}/latest`;

const LatestManifest = Schema.Struct({ version: Schema.String });

/** The version npm calls latest. */
export const fetchLatestVersion = Effect.gen(function* () {
  const client = (yield* HttpClient.HttpClient).pipe(HttpClient.filterStatusOk);
  const manifest = yield* client
    .get(LATEST_URL)
    .pipe(Effect.flatMap(HttpClientResponse.schemaBodyJson(LatestManifest)));
  return manifest.version;
}).pipe(
  Effect.mapError(
    (cause) =>
      new NetworkError({
        cause,
        status:
          isHttpClientError(cause) && cause.reason._tag === 'StatusCodeError'
            ? cause.reason.response.status
            : undefined,
      })
  ),
  Effect.withSpan('fetchLatestVersion')
);

/** Below 0 when `current` is older than `latest`, 0 when equal, above 0 when newer. None when either is not a version. */
export function compareVersions(current: string, latest: string): Option.Option<number> {
  return Result.all([SemVer.parse(current), SemVer.parse(latest)]).pipe(
    Result.getSuccess,
    Option.map(([a, b]) => SemVer.Order(a, b))
  );
}

/** What `dft update` prints after the current version, given the latest one. */
export function describeUpdate(current: string, latest: string): ReadonlyArray<string> {
  const comparison = Option.getOrElse(compareVersions(current, latest), () => -1);
  if (comparison === 0) return [`You have the latest version (${current}).`];
  if (comparison < 0) {
    return [`Update available: ${latest}`, `Run: bun add -g ${packageJson.name}@latest`];
  }
  return [`You have a newer version (${current}) than the published one (${latest}).`];
}

export const updateCommand = Effect.gen(function* () {
  yield* Console.log(`Current version: ${VERSION}`);
  const latest = yield* fetchLatestVersion;
  for (const line of describeUpdate(VERSION, latest)) yield* Console.log(line);
}).pipe(Effect.withSpan('updateCommand'));
