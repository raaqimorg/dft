import { describe, expect, test } from 'bun:test';
import { Effect, Layer, Option } from 'effect';
import { HttpClient } from 'effect/http';
import { HttpClientError, TransportError } from 'effect/http/HttpClientError';
import { TestConsole } from 'effect/testing';
import { consoleOutput, fakeHttp } from '../test-layers';
import {
  compareVersions,
  describeUpdate,
  fetchLatestVersion,
  updateCommand,
  VERSION,
} from './update';

describe('compareVersions', () => {
  test('returns 0 for equal versions', () => {
    expect(compareVersions('2.1.4', '2.1.4')).toEqual(Option.some(0));
  });

  test('returns -1 when current is older than latest', () => {
    expect(compareVersions('2.1.4', '2.1.5')).toEqual(Option.some(-1));
    expect(compareVersions('2.1.9', '2.2.0')).toEqual(Option.some(-1));
  });

  test('returns 1 when current is newer than latest', () => {
    expect(compareVersions('2.1.5', '2.1.4')).toEqual(Option.some(1));
    expect(compareVersions('2.10.0', '2.2.0')).toEqual(Option.some(1));
  });

  test('handles prerelease versions according to semver rules', () => {
    expect(compareVersions('2.1.5-beta.1', '2.1.5')).toEqual(Option.some(-1));
    expect(compareVersions('2.1.5', '2.1.5-beta.1')).toEqual(Option.some(1));
  });

  test('returns None when either is not a version', () => {
    expect(compareVersions('2.1.5', 'latest')).toEqual(Option.none());
  });
});

describe('describeUpdate', () => {
  test('says when the version is the latest', () => {
    expect(describeUpdate('3.0.0', '3.0.0')).toEqual(['You have the latest version (3.0.0).']);
  });

  test('tells how to update when a newer version exists', () => {
    expect(describeUpdate('3.0.0', '3.1.0')).toEqual([
      'Update available: 3.1.0',
      'Run: bun add -g @raaqimorg/dft@latest',
    ]);
  });

  test('says when the installed version is newer', () => {
    expect(describeUpdate('3.1.0', '3.0.0')).toEqual([
      'You have a newer version (3.1.0) than the published one (3.0.0).',
    ]);
  });
});

const failure = (client: Layer.Layer<HttpClient.HttpClient>) =>
  Effect.runPromise(Effect.flip(fetchLatestVersion).pipe(Effect.provide(client)));

describe('fetchLatestVersion', () => {
  test('reads the version from the registry', async () => {
    const version = await Effect.runPromise(
      fetchLatestVersion.pipe(Effect.provide(fakeHttp(JSON.stringify({ version: '9.9.9' }))))
    );
    expect(version).toBe('9.9.9');
  });

  test('says npm has no published version when npm answers 404', async () => {
    const error = await failure(fakeHttp('{}', 404));
    expect(error._tag).toBe('NetworkError');
    expect(error.message).toBe('Cannot check for updates: npm has no published version of dft.');
  });

  test('names the status when npm answers with another error', async () => {
    const error = await failure(fakeHttp('{}', 503));
    expect(error.message).toBe(
      'Cannot check for updates: npm answered with status 503. Try again later.'
    );
  });

  test('blames the connection when no answer arrives', async () => {
    const offline = Layer.succeed(
      HttpClient.HttpClient,
      HttpClient.make((request) =>
        Effect.fail(new HttpClientError({ reason: new TransportError({ request }) }))
      )
    );
    const error = await failure(offline);
    expect(error.message).toBe('Cannot check for updates. Check your internet connection.');
  });

  test('fails with NetworkError for a body without a version', async () => {
    const error = await Effect.runPromise(
      Effect.flip(fetchLatestVersion).pipe(Effect.provide(fakeHttp(JSON.stringify({ v: 1 }))))
    );
    expect(error._tag).toBe('NetworkError');
  });
});

describe('updateCommand', () => {
  test('prints the current version and the result', async () => {
    const output = await Effect.runPromise(
      Effect.andThen(updateCommand, consoleOutput).pipe(
        Effect.provide(fakeHttp(JSON.stringify({ version: VERSION }))),
        Effect.provide(TestConsole.layer)
      )
    );
    expect(output.log).toEqual([
      `Current version: ${VERSION}`,
      `You have the latest version (${VERSION}).`,
    ]);
  });
});
