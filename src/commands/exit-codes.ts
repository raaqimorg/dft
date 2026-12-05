import { constants } from 'node:os';
import type { DftError } from '../errors';

/** Process exit codes. 1 is left for unexpected errors and command-line mistakes, which `cli.ts` reports. */
export const ExitCodes = {
  SUCCESS: 0,
  UNEXPECTED: 1,
  INVALID_NAME: 2,
  NOT_FOUND: 3,
  ALREADY_EXISTS: 4,
  CORRUPTED: 5,
  CANCELLED: 6,
  FILESYSTEM_ERROR: 7,
  NETWORK_ERROR: 8,
  TUI_ERROR: 9,
} as const;

export type ExitCode = (typeof ExitCodes)[keyof typeof ExitCodes];

export function exitCodeFor(error: DftError): ExitCode {
  switch (error._tag) {
    case 'InvalidProjectName':
      return ExitCodes.INVALID_NAME;
    case 'ProjectNotFound':
      return ExitCodes.NOT_FOUND;
    case 'ProjectAlreadyExists':
      return ExitCodes.ALREADY_EXISTS;
    case 'ProjectCorrupted':
      return ExitCodes.CORRUPTED;
    case 'Cancelled':
      return ExitCodes.CANCELLED;
    case 'StorageError':
      return ExitCodes.FILESYSTEM_ERROR;
    case 'NetworkError':
      return ExitCodes.NETWORK_ERROR;
    case 'TuiError':
      return ExitCodes.TUI_ERROR;
  }
}

/** The exit code for a process stopped by `signal`: 128 plus the signal's number, as shells report it. */
export function signalExitCode(signal: 'SIGINT' | 'SIGTERM'): number {
  return 128 + constants.signals[signal];
}
