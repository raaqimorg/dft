<h1 align="center">dft <sub dir="rtl">عُمق</sub></h1>

<p align="center" dir="rtl"><b>قسّم المهمة وأنجزها مستوى بعد مستوى</b></p>
<p align="center">A terminal task manager: break a task into subtasks, and finish them one level at a time</p>

<p align="center">
  <a href="https://github.com/raaqimorg/dft/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/raaqimorg/dft/actions/workflows/ci.yml/badge.svg"></a>
  <a href="LICENSE"><img alt="Code: MIT" src="https://img.shields.io/badge/code-MIT-blue.svg"></a>
</p>

dft is a terminal task manager for breaking work down. Each project is a tree of tasks: open a task, split it into subtasks, and finish them one level at a time.

## What it does

- **A tree of tasks.** Each project is a tree, and a task holds subtasks as deep as you need.
- **One level at a time.** The screen shows the tasks at one level. Zen view shows only the task you are on.
- **Search and move.** Find any task in a project, and move it under another.
- **Plain files.** Each project is one JSON file, in a folder you can sync.

## Install

You need [Bun](https://bun.sh) 1.4 or later.

```bash
bun add -g @raaqimorg/dft
```

## Use it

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

## How it works

dft is a Bun program written with [Effect](https://effect.website). Each command is one Effect. The interactive screen is a reducer: each key becomes the next state and the actions to run.

| Part                             | Role                                                                                   |
| -------------------------------- | -------------------------------------------------------------------------------------- |
| [`src/cli.ts`](src/cli.ts)       | The entry: builds the commands, and turns each failure into a message and an exit code |
| [`src/commands/`](src/commands)  | One file for each command                                                              |
| [`src/data/`](src/data)          | The project file schema, the task tree, and the stores for projects and settings       |
| [`src/tui/`](src/tui)            | The interactive screen                                                                 |
| [`src/errors.ts`](src/errors.ts) | Every failure, as a tagged error                                                       |

## Develop

You need [Bun](https://bun.sh) 1.4 or later.

```bash
git clone https://github.com/raaqimorg/dft.git
cd dft
bun install           # also turns on the git hooks
bun run dev -- list   # runs dft from the source, here `dft list`
bun run ci            # format, lint, types, and tests
```

## Contributing

Report a problem or suggest a change with the [issue forms](https://github.com/raaqimorg/dft/issues/new/choose). To change code:

1. Open an issue.
2. Fork the repo, and branch off `main`.
3. Run `bun run ci`.
4. Open a pull request into `main`, with `Closes #<issue>` in its description.

[`CONTRIBUTING.md`](.github/CONTRIBUTING.md) gives the full steps. [`AGENTS.md`](AGENTS.md) gives the layout and the rules, written for AI agents and useful to anyone.

## Contact

[Raaqim](https://raaqim.org) maintains dft.

| For                                                             | Use                                                                   |
| --------------------------------------------------------------- | --------------------------------------------------------------------- |
| A problem or an idea                                            | The [issue forms](https://github.com/raaqimorg/dft/issues/new/choose) |
| A security report, kept private ([policy](.github/SECURITY.md)) | **Report a vulnerability** on the repository's Security tab           |
| Anything else                                                   | contact@raaqim.org                                                    |

## License

The code is [MIT](LICENSE). [`NOTICE`](NOTICE) lists any third-party material and its terms. The code of conduct is adapted from the [Contributor Covenant](https://www.contributor-covenant.org) 2.1.

<br>

<p align="center" dir="rtl">قَالَ رَسُولُ اللَّهِ ﷺ: «أَحَبُّ الأَعْمَالِ إِلَى اللَّهِ تَعَالَى أَدْوَمُهَا وَإِنْ قَلَّ»<br><sub>رواه مسلم (٧٨٣)</sub></p>
