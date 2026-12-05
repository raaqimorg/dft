import { describe, expect, test } from 'bun:test';
import {
  Cancelled,
  type DftError,
  InvalidProjectName,
  NetworkError,
  ProjectAlreadyExists,
  ProjectCorrupted,
  ProjectNotFound,
  StorageError,
  TuiError,
} from '../errors';
import { ExitCodes, exitCodeFor, signalExitCode } from './exit-codes';

describe('ExitCodes', () => {
  test('gives every outcome its own number', () => {
    const values = Object.values(ExitCodes);
    expect(new Set(values).size).toBe(values.length);
  });

  test('keeps 0 for success only', () => {
    expect(ExitCodes.SUCCESS).toBe(0);
  });
});

describe('exitCodeFor', () => {
  const cases: ReadonlyArray<readonly [DftError, number]> = [
    [new InvalidProjectName({ reason: 'x' }), 2],
    [new ProjectNotFound({ project: 'x' }), 3],
    [new ProjectAlreadyExists({ project: 'x' }), 4],
    [new ProjectCorrupted({ project: 'x', problem: 'json', detail: '' }), 5],
    [new Cancelled(), 6],
    [new StorageError({ action: 'x', cause: 'y' }), 7],
    [new NetworkError({ cause: 'y' }), 8],
    [new TuiError({ cause: 'y' }), 9],
  ];

  test('keeps the numbers the README documents', () => {
    for (const [error, code] of cases) {
      const actual: number = exitCodeFor(error);
      expect([error._tag, actual]).toEqual([error._tag, code]);
    }
  });
});

describe('signalExitCode', () => {
  test('is 128 plus the signal number, as shells report it', () => {
    expect(signalExitCode('SIGINT')).toBe(130);
    expect(signalExitCode('SIGTERM')).toBe(143);
  });
});
