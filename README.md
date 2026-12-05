# dft

<p>
  <a href="https://www.npmjs.com/package/@raaqimorg/dft"><img alt="npm" src="https://img.shields.io/npm/v/@raaqimorg/dft"></a>
  <a href="https://github.com/raaqimorg/dft/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/raaqimorg/dft/actions/workflows/ci.yml/badge.svg"></a>
  <a href="LICENSE"><img alt="Code: MIT" src="https://img.shields.io/badge/code-MIT-blue.svg"></a>
</p>

A terminal task manager for breaking work down. Each project is a tree of tasks: open a task, split it into subtasks, and finish them one level at a time.

## Install

dft runs on [Bun](https://bun.sh) 1.4 or later.

```bash
bun add -g @raaqimorg/dft
```

## Commands

| Command             | Aliases                   | What it does                                                           |
| ------------------- | ------------------------- | ---------------------------------------------------------------------- |
| `dft new <name>`    | `create`, `init`, `add`   | Create a project                                                       |
| `dft list`          | `ls`, `show`, `projects`  | List projects, newest first; names any file it cannot read             |
| `dft open <name>`   | `use`, `start`, `run`     | Open a project in the interactive screen                               |
| `dft <name>`        |                           | Same as `dft open <name>`                                              |
| `dft tree <name>`   | `view`                    | Print a project's tasks as a tree; `--no-status` hides `[ ]` and `[x]` |
| `dft delete <name>` | `rm`, `remove`            | Delete a project; `-y` skips the confirmation                          |
| `dft update`        | `upgrade`, `check-update` | Check for a newer version                                              |

`dft` alone reopens the project you opened last. If that project is gone, it opens the one you open most, and with no projects it lists them.

Project names use letters, numbers, `-`, and `_`, and cannot be a command or alias.

`dft --help` (`-h`) lists the commands, `dft help <command>` explains one, and `dft --version` (`-v`) prints the version.

## The interactive screen

dft remembers your view between sessions. **Zen** shows only the selected task; **List** shows every task at the current level.

| Key                     | Action                            |
| ----------------------- | --------------------------------- |
| `↑` `k` / `↓` `j`       | Move between tasks at this level  |
| `→` `l` `Enter` `Space` | Open the task to see its subtasks |
| `←` `h`                 | Back to the parent task           |
| `n`                     | New task                          |
| `e`                     | Edit the title                    |
| `d`                     | Mark done or open                 |
| `x`                     | Delete                            |
| `v`                     | Move under another task           |
| `/` `f`                 | Search all tasks                  |
| `m`                     | Switch Zen and List view          |
| `Cmd+C`                 | Copy the title                    |
| `?`                     | Show the keys                     |
| `q`                     | Quit                              |

Open tasks come first, then tasks with more subtasks. A task shows `[N]` for the number of tasks under it, `(done)` when it and everything under it is finished, and `(done, partial)` when it is marked done but has open tasks under it.

Marking a task done also marks everything under it done. Reopening a task also reopens every finished task above it.

## Your data

Each project is one JSON file. dft keeps them in:

| System  | Folder                                          |
| ------- | ----------------------------------------------- |
| macOS   | `~/Library/Application Support/dft/`            |
| Linux   | `$XDG_DATA_HOME/dft/`, or `~/.local/share/dft/` |
| Windows | `%APPDATA%\dft\`                                |

Set `DFT_DATA_DIR` to use another folder, for example one you sync. dft 3 reads the files dft 1 and 2 wrote, without changes, and keeps any field it does not know when it saves. If another dft changes or deletes a project while you have it open, the screen refuses to save over it; quit and reopen the project to see the change. The first command that uses projects moves their `depthfirst` folder to `dft`, unless a `dft` folder already exists.

Exit codes: `0` success, `1` unexpected error or a command-line mistake, `2` invalid name, `3` not found, `4` already exists, `5` corrupted file, `6` cancelled, `7` file system error, `8` network error, `9` screen error, such as opening the screen without a terminal, and `130` or `143` when SIGINT (Ctrl+C) or SIGTERM stops dft.

## Development

```bash
git clone https://github.com/raaqimorg/dft.git
cd dft
bun install
bun run dev -- list
bun run ci
```

## Contributing

Report a problem with the [Bug report](https://github.com/raaqimorg/dft/issues/new?template=bug-report.yml) form, and suggest a change with the [Feature request](https://github.com/raaqimorg/dft/issues/new?template=feature-request.yml) form. To change code:

1. Open an issue.
2. Fork the repo, and branch off `main`.
3. Run `bun run ci`.
4. Open a pull request into `main`, with `Closes #<issue>` in its description.

[`CONTRIBUTING.md`](.github/CONTRIBUTING.md) gives the full steps. [`AGENTS.md`](AGENTS.md) gives the layout and the rules, written for AI agents and useful to anyone.

<details>
<summary><b>What <code>bun run ci</code> checks</b></summary>
<br>

It runs the format check (oxfmt), the lint (oxlint with type information), the type check (`tsc`), and the tests (`bun test`).

The pre-commit hook checks the commit identity, the forbidden terms, and the format. The pre-push hook runs the lint and the tests. GitHub Actions runs `bun run ci` and gitleaks on every push and pull request.

</details>

## Contact

[Raaqim](https://raaqim.org) maintains dft. Raaqim builds Arabic and Islamic digital projects.

| For                                                             | Use                                                                                                  |
| --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| A problem with dft                                              | The [Bug report](https://github.com/raaqimorg/dft/issues/new?template=bug-report.yml) form           |
| A new capability                                                | The [Feature request](https://github.com/raaqimorg/dft/issues/new?template=feature-request.yml) form |
| A security report, kept private ([policy](.github/SECURITY.md)) | **Report a vulnerability** on the repository's Security tab                                          |
| Anything else                                                   | contact@raaqim.org                                                                                   |

## License

The code is [MIT](LICENSE). The code of conduct is in [`.github/CODE_OF_CONDUCT.md`](.github/CODE_OF_CONDUCT.md).
