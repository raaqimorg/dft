import { describe, expect, test } from 'bun:test';
import { Effect, Result } from 'effect';
import { COMMAND_WORDS } from '../command-names';
import { decodeProjectName, validateProjectName, validateTitle } from './validation';

function failure(result: Result.Result<string, string>): string | undefined {
  return Result.isFailure(result) ? result.failure : undefined;
}

describe('validateProjectName', () => {
  test('accepts valid project names', () => {
    for (const name of ['my-project', 'project123', 'test_project', 'a', 'a'.repeat(50)]) {
      expect(validateProjectName(name)).toEqual(Result.succeed(name));
    }
  });

  test('rejects empty names', () => {
    expect(failure(validateProjectName(''))).toBe(
      'Project name must be at least 1 character long.'
    );
  });

  test('rejects names longer than 50 characters', () => {
    expect(failure(validateProjectName('a'.repeat(51)))).toBe(
      'Project name must be 50 characters or less.'
    );
  });

  test('rejects names starting with a symbol', () => {
    expect(failure(validateProjectName('-project'))).toBe(
      'Project name must start with a letter or number.'
    );
  });

  test('rejects names with invalid characters', () => {
    expect(failure(validateProjectName('my project'))).toBe(
      'Project name can only contain letters, numbers, hyphens, and underscores.'
    );
  });

  test('reports only the first problem', () => {
    expect(failure(validateProjectName('-'.repeat(60)))).toBe(
      'Project name must be 50 characters or less.'
    );
  });

  test('rejects every command and alias, in any case', () => {
    for (const word of COMMAND_WORDS) {
      expect(failure(validateProjectName(word))).toBe(
        `'${word}' is a dft command. Please choose another name.`
      );
    }
    expect(failure(validateProjectName('LS'))).toContain('dft command');
  });
});

describe('decodeProjectName', () => {
  test('succeeds with a valid name', async () => {
    expect(await Effect.runPromise(decodeProjectName('plan'))).toBe('plan');
  });

  test('fails with InvalidProjectName and the reason', async () => {
    const error = await Effect.runPromise(Effect.flip(decodeProjectName('my project')));
    expect(error._tag).toBe('InvalidProjectName');
    expect(error.message).toContain('letters, numbers, hyphens, and underscores');
  });
});

describe('validateTitle', () => {
  test('accepts a title and trims it', () => {
    expect(validateTitle('  Build authentication  ')).toEqual(
      Result.succeed('Build authentication')
    );
  });

  test('accepts any text, including Arabic and punctuation', () => {
    expect(validateTitle('مرحبا: v2.0?')).toEqual(Result.succeed('مرحبا: v2.0?'));
  });

  test('rejects empty and whitespace-only titles', () => {
    for (const title of ['', '   ']) {
      expect(failure(validateTitle(title))).toBe(
        'Title cannot be empty or contain only whitespace.'
      );
    }
  });

  test('rejects titles longer than 200 characters', () => {
    expect(failure(validateTitle('a'.repeat(201)))).toBe('Title must be 200 characters or less.');
    expect(Result.isSuccess(validateTitle('a'.repeat(200)))).toBe(true);
  });
});
