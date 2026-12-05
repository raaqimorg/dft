import { describe, expect, test } from 'bun:test';
import { formatCheckbox, printable, truncate } from './format';

describe('truncate', () => {
  test('returns text unchanged if shorter than max', () => {
    expect(truncate('hello', 10)).toBe('hello');
  });

  test('returns text unchanged if equal to max', () => {
    expect(truncate('hello', 5)).toBe('hello');
  });

  test('truncates with ellipsis if longer than max', () => {
    expect(truncate('hello world', 8)).toBe('hello...');
  });

  test('handles very short max length', () => {
    expect(truncate('hello', 4)).toBe('h...');
  });
});

describe('formatCheckbox', () => {
  test('returns [ ] for open status', () => {
    expect(formatCheckbox('open')).toBe('[ ]');
  });

  test('returns [x] for done status', () => {
    expect(formatCheckbox('done')).toBe('[x]');
  });
});

describe('printable', () => {
  test('replaces C0, DEL, and C1 control characters with ?', () => {
    expect(printable('a\u0000b\u001Bc\u007Fd\u0085e\u009Ff')).toBe('a?b?c?d?e?f');
  });

  test('keeps every other character', () => {
    expect(printable('Plan مهمة été 🚀 ~')).toBe('Plan مهمة été 🚀 ~');
  });
});
