import { Schema } from 'effect';

export const MAX_TITLE_LENGTH = 200;

/** How many levels tasks may nest below the root. Deeper files would overflow the stack. */
export const MAX_DEPTH = 1000;

export const NodeStatus = Schema.Literals(['open', 'done']);
export type NodeStatus = typeof NodeStatus.Type;

/** One task. The project's root node holds the top-level tasks and is never shown. */
export type Node = {
  readonly id: string;
  readonly title: string;
  readonly status: NodeStatus;
  readonly children: ReadonlyArray<Node>;
  readonly created_at: string;
  readonly completed_at: string | null;
  /** Fields a newer dft may add. They are kept as they are, so saving never drops them. */
  readonly [field: string]: unknown;
};

/** Unknown fields pass through decoding and encoding, so a file from a newer dft keeps them. */
const KeepUnknownFields = [Schema.Record(Schema.String, Schema.Unknown)] as const;

export const Node: Schema.Codec<Node> = Schema.StructWithRest(
  Schema.Struct({
    id: Schema.String.check(
      Schema.isBetweenLength(36, 36, { message: 'id must be a 36-character UUID' })
    ),
    title: Schema.String.check(
      Schema.isBetweenLength(1, MAX_TITLE_LENGTH, {
        message: `title must be 1-${MAX_TITLE_LENGTH} characters`,
      })
    ),
    status: NodeStatus,
    children: Schema.Array(Schema.suspend((): Schema.Codec<Node> => Node)),
    created_at: Schema.String,
    completed_at: Schema.NullOr(Schema.String),
  }),
  KeepUnknownFields
);

/** One project, stored as one JSON file. dft 1 and 2 wrote this same shape. */
export const Project = Schema.StructWithRest(
  Schema.Struct({
    project_name: Schema.String,
    version: Schema.String,
    created_at: Schema.String,
    modified_at: Schema.String,
    root: Node,
    /** dft 2 kept open counts here. dft 3 keeps them in the config and ignores this field. */
    open_count: Schema.optionalKey(Schema.Number),
  }),
  KeepUnknownFields
);
export type Project = typeof Project.Type;

export const ViewMode = Schema.Literals(['list', 'zen']);
export type ViewMode = typeof ViewMode.Type;

/** The version written into new project files. dft 1 and 2 wrote the same. */
export const SCHEMA_VERSION = '1.0.0';
