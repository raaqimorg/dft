const CONTROL_CHARACTER = /\p{Cc}/u;

/** Appends what the user typed or pasted to a text field, ignoring control keys. */
export function typeIntoField(value: string, typed: string): string {
  if (typed === '' || CONTROL_CHARACTER.test(typed)) return value;
  return value + typed;
}

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** Removes the last character the user sees, which may span several code units. */
export function eraseLastCharacter(value: string): string {
  const last = [...graphemes.segment(value)].at(-1);
  return last === undefined ? value : value.slice(0, last.index);
}
