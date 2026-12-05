import { Effect, Result, Schema } from 'effect';
import { COMMAND_WORDS } from '../command-names';
import { InvalidProjectName } from '../errors';
import { MAX_TITLE_LENGTH } from './schema';

const MAX_NAME_LENGTH = 50;

/** A name `dft new` accepts. Checks run in order, and the first failure is the one reported. */
export const ProjectName = Schema.String.check(
  Schema.isMinLength(1, { message: 'Project name must be at least 1 character long.' }),
  Schema.isMaxLength(MAX_NAME_LENGTH, {
    message: `Project name must be ${MAX_NAME_LENGTH} characters or less.`,
  }),
  Schema.isPattern(/^[a-z0-9]/iu, { message: 'Project name must start with a letter or number.' }),
  Schema.isPattern(/^[\w-]+$/u, {
    message: 'Project name can only contain letters, numbers, hyphens, and underscores.',
  })
).pipe(
  Schema.check(
    Schema.makeFilter((name: string) =>
      COMMAND_WORDS.includes(name.toLowerCase())
        ? `'${name}' is a dft command. Please choose another name.`
        : undefined
    )
  )
);

/** A trimmed task title of 1 to 200 characters. */
export const TaskTitle = Schema.String.check(
  Schema.isMinLength(1, { message: 'Title cannot be empty or contain only whitespace.' }),
  Schema.isMaxLength(MAX_TITLE_LENGTH, {
    message: `Title must be ${MAX_TITLE_LENGTH} characters or less.`,
  })
);

function firstMessage(error: Schema.SchemaError): string {
  return error.message.split('\n')[0] ?? error.message;
}

/** The name, or the reason it is refused. */
export function validateProjectName(name: string): Result.Result<string, string> {
  return Schema.decodeUnknownResult(ProjectName)(name).pipe(Result.mapError(firstMessage));
}

/** The trimmed title, or the reason it is refused. */
export function validateTitle(title: string): Result.Result<string, string> {
  return Schema.decodeUnknownResult(TaskTitle)(title.trim()).pipe(Result.mapError(firstMessage));
}

export const decodeProjectName = (name: string): Effect.Effect<string, InvalidProjectName> =>
  validateProjectName(name).pipe(
    Result.match({
      onSuccess: Effect.succeed,
      onFailure: (reason) => Effect.fail(new InvalidProjectName({ reason })),
    })
  );
