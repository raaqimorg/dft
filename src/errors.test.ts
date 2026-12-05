import { describe, expect, test } from 'bun:test';
import {
  Cancelled,
  InvalidProjectName,
  NetworkError,
  ProjectAlreadyExists,
  ProjectCorrupted,
  ProjectNotFound,
  StorageError,
  TuiError,
} from './errors';

describe('error messages', () => {
  test('InvalidProjectName shows the reason', () => {
    expect(new InvalidProjectName({ reason: 'Too long.' }).message).toBe('Too long.');
  });

  test('ProjectNotFound points to dft list', () => {
    expect(new ProjectNotFound({ project: 'plan' }).message).toBe(
      "Project 'plan' not found. Use 'dft list' to see available projects."
    );
  });

  test('ProjectAlreadyExists points to dft open', () => {
    expect(new ProjectAlreadyExists({ project: 'plan' }).message).toBe(
      "Project 'plan' already exists. Use 'dft open plan' to work on it."
    );
  });

  test('ProjectCorrupted tells bad JSON from a bad shape', () => {
    expect(new ProjectCorrupted({ project: 'p', problem: 'json', detail: 'x' }).message).toBe(
      "Project 'p' has invalid JSON. The file may be corrupted."
    );
    expect(
      new ProjectCorrupted({ project: 'p', problem: 'structure', detail: 'Missing key' }).message
    ).toBe("Project 'p' has an invalid structure: Missing key");
  });

  test('StorageError names the action and the cause', () => {
    expect(new StorageError({ action: 'write the project file', cause: 'EACCES' }).message).toBe(
      'Cannot write the project file: EACCES'
    );
  });

  test('Cancelled, NetworkError, and TuiError read as sentences', () => {
    expect(new Cancelled().message).toBe('Cancelled.');
    expect(new NetworkError({ cause: 'offline' }).message).toBe(
      'Cannot check for updates. Check your internet connection.'
    );
    expect(new TuiError({ cause: new Error('no tty') }).message).toBe('no tty');
  });

  test('NetworkError names the status npm answered with', () => {
    expect(new NetworkError({ cause: 'x', status: 404 }).message).toBe(
      'Cannot check for updates: npm has no published version of dft.'
    );
    expect(new NetworkError({ cause: 'x', status: 500 }).message).toBe(
      'Cannot check for updates: npm answered with status 500. Try again later.'
    );
  });

  test('every error is an Error with its tag', () => {
    const error = new ProjectNotFound({ project: 'plan' });
    expect(error).toBeInstanceOf(Error);
    expect(error._tag).toBe('ProjectNotFound');
  });
});
