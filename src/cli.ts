#!/usr/bin/env bun
import { BunRuntime, BunServices } from '@effect/platform-bun';
import { Cause, Console, Effect, Exit, Layer, Option, Predicate } from 'effect';
import { Argument, Command, Flag } from 'effect/cli';
import { FetchHttpClient } from 'effect/http';
import packageJson from '../package.json' with { type: 'json' };
import { COMMANDS, type CommandName, normalizeArgs } from './command-names';
import { defaultCommand } from './commands/default';
import { deleteCommand } from './commands/delete';
import { ExitCodes, exitCodeFor, signalExitCode } from './commands/exit-codes';
import { listCommand } from './commands/list';
import { newCommand } from './commands/new';
import { openCommand } from './commands/open';
import { treeCommand } from './commands/tree';
import { updateCommand } from './commands/update';
import { ConfigStore } from './data/config';
import { migrateAppDir } from './data/migrate';
import { AppPaths } from './data/paths';
import { ProjectStore } from './data/storage';
import type { DftError } from './errors';
import { TuiRenderer } from './tui/app';
import { Clipboard } from './tui/clipboard';

const projectName = Argument.String('project_name');

function describe(name: CommandName, description: string): string {
  return `${description} (aliases: ${COMMANDS[name].join(', ')})`;
}

/** Runs `command` after moving dft 1 and 2's data folder, so only commands that use projects move it. */
const withData = <A, E, R>(command: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const paths = yield* AppPaths;
    if (yield* migrateAppDir()) yield* Console.error(`Moved your projects to ${paths.appDir}`);
    return yield* command;
  });

const dft = Command.make('dft', {}, () => withData(defaultCommand)).pipe(
  Command.withDescription(packageJson.description),
  Command.withSubcommands([
    Command.make('new', { name: projectName }, ({ name }) => withData(newCommand(name))).pipe(
      Command.withDescription(describe('new', 'Create a project'))
    ),
    Command.make('list', {}, () => withData(listCommand)).pipe(
      Command.withDescription(describe('list', 'List projects, newest first'))
    ),
    Command.make('open', { name: projectName }, ({ name }) => withData(openCommand(name))).pipe(
      Command.withDescription(describe('open', 'Open a project in the interactive screen'))
    ),
    Command.make(
      'tree',
      {
        name: projectName,
        status: Flag.Boolean('status').pipe(
          Flag.withDefault(true),
          Flag.withDescription('Show the [ ] and [x] markers; --no-status hides them')
        ),
      },
      ({ name, status }) => withData(treeCommand(name, { status }))
    ).pipe(Command.withDescription(describe('tree', "Print a project's tasks as a tree"))),
    Command.make(
      'delete',
      {
        name: projectName,
        yes: Flag.Boolean('yes').pipe(
          Flag.withAlias('y'),
          Flag.withDefault(false),
          Flag.withDescription('Skip the confirmation')
        ),
      },
      ({ name, yes }) => withData(deleteCommand(name, { yes }))
    ).pipe(Command.withDescription(describe('delete', 'Delete a project'))),
    Command.make('update', {}, () => updateCommand).pipe(
      Command.withDescription(describe('update', 'Check for a newer version'))
    ),
  ])
);

const isDftError = (error: unknown): error is DftError =>
  Predicate.isTagged(error, 'InvalidProjectName') ||
  Predicate.isTagged(error, 'ProjectNotFound') ||
  Predicate.isTagged(error, 'ProjectAlreadyExists') ||
  Predicate.isTagged(error, 'ProjectCorrupted') ||
  Predicate.isTagged(error, 'StorageError') ||
  Predicate.isTagged(error, 'Cancelled') ||
  Predicate.isTagged(error, 'NetworkError') ||
  Predicate.isTagged(error, 'TuiError');

/** Prints a failure and returns its exit code. The parser already printed its own errors. */
const report = (cause: Cause.Cause<unknown>): Effect.Effect<number> => {
  const error = Cause.squash(cause);
  if (isDftError(error)) {
    const print = error._tag === 'Cancelled' ? Console.log : Console.error;
    return print(error.message).pipe(Effect.as(exitCodeFor(error)));
  }
  if (Predicate.isTagged(error, 'ShowHelp') || Cause.hasInterruptsOnly(cause)) {
    return Effect.succeed(ExitCodes.UNEXPECTED);
  }
  const message = error instanceof Error ? error.message : String(error);
  return Console.error(`Error: ${message}`).pipe(Effect.as(ExitCodes.UNEXPECTED));
};

/** Runs dft with the arguments after `dft`, and returns the exit code. */
export const main = (args: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    yield* Command.runWith(dft, { version: packageJson.version })(normalizeArgs(args));
    return ExitCodes.SUCCESS;
  }).pipe(Effect.catchCause(report));

/** Every service dft's commands use, on top of Bun's file system, terminal, and processes. */
export const AppLayer = Layer.mergeAll(
  ProjectStore.layer,
  ConfigStore.layer,
  Clipboard.layer,
  TuiRenderer.layer,
  FetchHttpClient.layer
).pipe(Layer.provideMerge(AppPaths.layer), Layer.provideMerge(BunServices.layer));

if (import.meta.main) {
  // The runtime turns SIGINT and SIGTERM into an interrupt, which lets a save in progress finish.
  // This only remembers which signal came, so dft can exit with the code a shell expects.
  let stoppedBy = Option.none<'SIGINT' | 'SIGTERM'>();
  const remember = (signal: 'SIGINT' | 'SIGTERM') => {
    stoppedBy = Option.some(signal);
  };
  process.once('SIGINT', remember);
  process.once('SIGTERM', remember);
  BunRuntime.runMain(main(process.argv.slice(2)).pipe(Effect.provide(AppLayer)), {
    disableErrorReporting: true,
    teardown: (exit, onExit) => {
      const code = Exit.isSuccess(exit) && Predicate.isNumber(exit.value) ? exit.value : 1;
      onExit(Option.match(stoppedBy, { onNone: () => code, onSome: signalExitCode }));
    },
  });
}
