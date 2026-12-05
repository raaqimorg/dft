import { describe, expect, test } from 'bun:test';
import { BunServices } from '@effect/platform-bun';
import { Effect } from 'effect';
import { Clipboard, type ClipboardCommand, clipboardCommands } from './clipboard';

describe('clipboardCommands', () => {
  test('uses pbcopy on macOS and clip on Windows', () => {
    expect(clipboardCommands('darwin')).toEqual([['pbcopy']]);
    expect(clipboardCommands('win32')).toEqual([['clip']]);
  });

  test('tries wl-copy first on Linux, then xclip and xsel', () => {
    expect(clipboardCommands('linux').map(([program]) => program)).toEqual([
      'wl-copy',
      'xclip',
      'xsel',
    ]);
  });
});

/** Copies `text` with a clipboard that tries `commands`, using real processes. */
function copyWith(commands: ReadonlyArray<ClipboardCommand>, text = 'hello') {
  return Effect.runPromise(
    Effect.gen(function* () {
      const clipboard = yield* Clipboard.make(commands);
      return yield* clipboard.copy(text);
    }).pipe(Effect.provide(BunServices.layer))
  );
}

describe('Clipboard.copy', () => {
  test('succeeds when a command takes the text', async () => {
    expect(await copyWith([['cat']])).toBe(true);
  });

  test('sends the text on standard input', async () => {
    // `grep -q` exits 0 only when the text it reads matches.
    expect(await copyWith([['grep', '-q', 'Plan: مرحبا']], 'Plan: مرحبا')).toBe(true);
    expect(await copyWith([['grep', '-q', 'other']], 'Plan')).toBe(false);
  });

  test('tries the next command when one fails or is missing', async () => {
    expect(await copyWith([['false'], ['dft-no-such-program'], ['cat']])).toBe(true);
  });

  test('fails when no command works', async () => {
    expect(await copyWith([['false'], ['dft-no-such-program']])).toBe(false);
  });
});
