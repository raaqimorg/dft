/** Shortens `text` to `maxLength` characters, ending in "..." when cut. */
export function truncate(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  return `${text.slice(0, Math.max(maxLength - 3, 0))}...`;
}

export function formatCheckbox(status: 'open' | 'done'): string {
  return status === 'done' ? '[x]' : '[ ]';
}

/**
 * `text` with each control character (C0, DEL, and C1) shown as `?`, as `ls` does, so printing a
 * title or a file name cannot move the cursor, ring the bell, or retitle the terminal.
 */
export function printable(text: string): string {
  return text.replaceAll(/\p{Cc}/gu, '?');
}
