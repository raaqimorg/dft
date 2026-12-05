import { platform } from 'node:os';
import { Context, Effect, Layer, Stream } from 'effect';
import { ChildProcess, ChildProcessSpawner } from 'effect/process';

/** A program and its arguments. */
export type ClipboardCommand = readonly [program: string, ...args: ReadonlyArray<string>];

/** Clipboard commands to try, in order, for each platform. */
export function clipboardCommands(os: NodeJS.Platform): ReadonlyArray<ClipboardCommand> {
  if (os === 'darwin') return [['pbcopy']];
  if (os === 'win32') return [['clip']];
  return [['wl-copy'], ['xclip', '-selection', 'clipboard'], ['xsel', '--clipboard', '--input']];
}

export class Clipboard extends Context.Service<
  Clipboard,
  {
    /** Copies `text` with the first command that works. False when none does. */
    copy(text: string): Effect.Effect<boolean>;
  }
>()('dft/tui/Clipboard') {
  /** A clipboard that tries `commands` in order. */
  static readonly make = Effect.fn('Clipboard.make')(function* (
    commands: ReadonlyArray<ClipboardCommand>
  ) {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

    const pipeTo = ([program, ...args]: ClipboardCommand, text: string) =>
      spawner
        .exitCode(
          ChildProcess.make(program, args, {
            stdin: Stream.make(new TextEncoder().encode(text)),
            stdout: 'ignore',
            stderr: 'ignore',
          })
        )
        .pipe(
          Effect.map((code) => code === ChildProcessSpawner.ExitCode(0)),
          Effect.orElseSucceed(() => false)
        );

    const copy = Effect.fn('Clipboard.copy')(function* (text: string) {
      for (const command of commands) {
        if (yield* pipeTo(command, text)) return true;
      }
      return false;
    });

    return Clipboard.of({ copy });
  });

  static readonly layer = Layer.effect(Clipboard, Clipboard.make(clipboardCommands(platform())));
}
