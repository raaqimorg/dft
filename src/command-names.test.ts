import { describe, expect, test } from 'bun:test';
import { COMMAND_WORDS, COMMANDS, normalizeArgs, resolveAlias } from './command-names';

describe('COMMAND_WORDS', () => {
  test('holds every command, every alias, help, and version', () => {
    for (const [name, aliases] of Object.entries(COMMANDS)) {
      expect(COMMAND_WORDS).toContain(name);
      for (const alias of aliases) expect(COMMAND_WORDS).toContain(alias);
    }
    expect(COMMAND_WORDS).toContain('help');
    expect(COMMAND_WORDS).toContain('version');
  });

  test('has no word twice', () => {
    expect(new Set(COMMAND_WORDS).size).toBe(COMMAND_WORDS.length);
  });
});

describe('resolveAlias', () => {
  test('maps every alias to its command', () => {
    for (const [name, aliases] of Object.entries(COMMANDS)) {
      for (const alias of aliases) expect(resolveAlias(alias)).toBe(name);
    }
  });

  test('leaves other words alone', () => {
    expect(resolveAlias('list')).toBe('list');
    expect(resolveAlias('plan')).toBe('plan');
  });
});

describe('normalizeArgs', () => {
  test('passes an empty list and flags through', () => {
    expect(normalizeArgs([])).toEqual([]);
    expect(normalizeArgs(['--version'])).toEqual(['--version']);
    expect(normalizeArgs(['-h'])).toEqual(['-h']);
  });

  test('keeps a command and its arguments', () => {
    expect(normalizeArgs(['tree', 'plan', '--no-status'])).toEqual(['tree', 'plan', '--no-status']);
  });

  test('turns an alias into its command', () => {
    expect(normalizeArgs(['ls'])).toEqual(['list']);
    expect(normalizeArgs(['rm', 'plan', '-y'])).toEqual(['delete', 'plan', '-y']);
    expect(normalizeArgs(['check-update'])).toEqual(['update']);
  });

  test('opens a project named as the first word', () => {
    expect(normalizeArgs(['plan'])).toEqual(['open', 'plan']);
  });

  test('turns help into --help, for dft or for a command', () => {
    expect(normalizeArgs(['help'])).toEqual(['--help']);
    expect(normalizeArgs(['help', 'rm'])).toEqual(['delete', '--help']);
  });

  test('turns version into --version', () => {
    expect(normalizeArgs(['version'])).toEqual(['--version']);
  });
});
