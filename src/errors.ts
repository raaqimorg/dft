import { Schema } from 'effect';

/** A project name that `dft new` refuses. `reason` is the sentence shown to the user. */
export class InvalidProjectName extends Schema.TaggedError<InvalidProjectName>()(
  'InvalidProjectName',
  { reason: Schema.String }
) {
  override get message(): string {
    return this.reason;
  }
}

export class ProjectNotFound extends Schema.TaggedError<ProjectNotFound>()('ProjectNotFound', {
  project: Schema.String,
}) {
  override get message(): string {
    return `Project '${this.project}' not found. Use 'dft list' to see available projects.`;
  }
}

export class ProjectAlreadyExists extends Schema.TaggedError<ProjectAlreadyExists>()(
  'ProjectAlreadyExists',
  { project: Schema.String }
) {
  override get message(): string {
    return `Project '${this.project}' already exists. Use 'dft open ${this.project}' to work on it.`;
  }
}

/** A project file that is not JSON, or not the shape dft writes. */
export class ProjectCorrupted extends Schema.TaggedError<ProjectCorrupted>()('ProjectCorrupted', {
  project: Schema.String,
  problem: Schema.Literals(['json', 'structure']),
  detail: Schema.String,
}) {
  override get message(): string {
    return this.problem === 'json'
      ? `Project '${this.project}' has invalid JSON. The file may be corrupted.`
      : `Project '${this.project}' has an invalid structure: ${this.detail}`;
  }
}

/** A file or folder that dft cannot read, write, move, or delete. */
export class StorageError extends Schema.TaggedError<StorageError>()('StorageError', {
  action: Schema.String,
  cause: Schema.Defect(),
}) {
  override get message(): string {
    return `Cannot ${this.action}: ${String(this.cause)}`;
  }
}

/** The user answered no to a confirmation. */
export class Cancelled extends Schema.TaggedError<Cancelled>()('Cancelled', {}) {
  override get message(): string {
    return 'Cancelled.';
  }
}

/** The update check failed. `status` is the HTTP status npm answered with, when it answered. */
export class NetworkError extends Schema.TaggedError<NetworkError>()('NetworkError', {
  cause: Schema.Defect(),
  status: Schema.optional(Schema.Number),
}) {
  override get message(): string {
    if (this.status === 404)
      return 'Cannot check for updates: npm has no published version of dft.';
    if (this.status !== undefined) {
      return `Cannot check for updates: npm answered with status ${this.status}. Try again later.`;
    }
    return 'Cannot check for updates. Check your internet connection.';
  }
}

/** The interactive screen failed to start or crashed. */
export class TuiError extends Schema.TaggedError<TuiError>()('TuiError', {
  cause: Schema.Defect(),
}) {
  override get message(): string {
    return this.cause instanceof Error ? this.cause.message : String(this.cause);
  }
}

/** Every failure a dft command reports to the user. */
export type DftError =
  | InvalidProjectName
  | ProjectNotFound
  | ProjectAlreadyExists
  | ProjectCorrupted
  | StorageError
  | Cancelled
  | NetworkError
  | TuiError;
