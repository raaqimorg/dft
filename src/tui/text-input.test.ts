import { describe, expect, test } from 'bun:test';
import { eraseLastCharacter, typeIntoField } from './text-input';

describe('typeIntoField', () => {
  test('keeps capital letters as typed', () => {
    expect(typeIntoField('Ship', 'V')).toBe('ShipV');
  });

  test('accepts Arabic', () => {
    expect(typeIntoField('', 'م')).toBe('م');
  });

  test('accepts punctuation', () => {
    expect(typeIntoField('Why', '?')).toBe('Why?');
  });

  test('accepts pasted text', () => {
    expect(typeIntoField('', 'Plan: v2.0')).toBe('Plan: v2.0');
  });

  test('ignores control characters', () => {
    expect(typeIntoField('a', '\u001B')).toBe('a');
    expect(typeIntoField('a', '\t')).toBe('a');
  });
});

describe('eraseLastCharacter', () => {
  test('removes one letter', () => {
    expect(eraseLastCharacter('abc')).toBe('ab');
  });

  test('removes a whole emoji', () => {
    expect(eraseLastCharacter('done 👍🏽')).toBe('done ');
  });

  test('leaves an empty field empty', () => {
    expect(eraseLastCharacter('')).toBe('');
  });
});
