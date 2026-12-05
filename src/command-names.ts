/** Every command and its aliases. The CLI registers these, and project names may not use them. */
export const COMMANDS = {
  new: ['create', 'init', 'add'],
  list: ['ls', 'show', 'projects'],
  open: ['use', 'start', 'run'],
  tree: ['view'],
  delete: ['rm', 'remove'],
  update: ['upgrade', 'check-update'],
} as const satisfies Record<string, readonly string[]>;

export type CommandName = keyof typeof COMMANDS;

const COMMAND_NAMES = Object.keys(COMMANDS) as ReadonlyArray<string>;

export const COMMAND_WORDS: readonly string[] = [
  ...COMMAND_NAMES,
  ...Object.values(COMMANDS).flat(),
  'help',
  'version',
];

/** The command an alias stands for, or the word itself when it is not an alias. */
export function resolveAlias(word: string): string {
  for (const [name, aliases] of Object.entries(COMMANDS)) {
    if ((aliases as ReadonlyArray<string>).includes(word)) return name;
  }
  return word;
}

/**
 * Turns what the user typed into what the parser takes: aliases become their command,
 * `dft help [command]` becomes `--help`, `dft version` becomes `--version`,
 * and `dft <name>` becomes `dft open <name>`.
 */
export function normalizeArgs(args: ReadonlyArray<string>): ReadonlyArray<string> {
  const [first, ...rest] = args;
  if (first === undefined || first.startsWith('-')) return args;
  if (first === 'help') return [...rest.map((word) => resolveAlias(word)), '--help'];
  if (first === 'version') return ['--version'];
  const command = resolveAlias(first);
  if (COMMAND_NAMES.includes(command)) return [command, ...rest];
  return ['open', ...args];
}
