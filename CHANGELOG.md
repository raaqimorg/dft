# Changelog

## Unreleased

dft is rewritten on [Effect](https://effect.website) 4. Commands, keys, and project files work as before, and dft 1 and 2 still read the files.

### Changed

- `dft --version` is now also `-v` instead of `-V`. `dft help <command>` explains a command.
- The command line comes from `effect/cli` instead of `commander`, so `--help` looks different. Each command's help lists its aliases.
- A command-line mistake, such as an unknown flag or a missing name, exits with `1` after showing the command's help.
- An invalid project file now reports its problem on one line, from the file's schema.
- Replaced `commander` with `effect` and `@effect/platform-bun`.

### Fixed

- Ctrl+C in the interactive screen exits cleanly with `0`. Before, a key that arrived as the screen closed could crash dft with exit code `1`.
- Opening the interactive screen without a terminal, such as from a script or with input redirected, fails with exit code `9`. Before, dft waited forever.
- `dft update` says when npm has no published version, or names the status npm answered with. Before, every failure told you to check your internet connection.
- `dft list` names each project file it cannot read, on stderr. Before, it left those projects out without a word.
- Only commands that use projects move the old `depthfirst` folder. Before, `dft --version`, `dft --help`, and `dft update` moved it too.
- `dft tree`, `dft open`, and `dft delete` refuse a project name with a slash or a backslash. Before, `dft delete -y ../x` deleted a `.json` file outside the projects folder.
- Opening a project named `constructor` or `tostring` counts its opens. Before, it wrote a broken count to `config.json`.
- A project file with tasks nested more than 1000 levels deep reports that problem. Before, it crashed `dft tree`, `dft open`, and all of `dft list`.
- `dft tree` and `dft list` show control characters in titles and names as `?`. Before, a title holding a terminal escape code could clear the screen or retitle the window.
- A project file that repeats a task id gets a new id for each later copy when it loads. Before, one key press in the screen could change, move, or delete several tasks.
- SIGINT or SIGTERM sent to the screen finishes the save already under way. Before, a change made just before the signal was lost.
- Opening a dialog in a terminal 4 columns wide or less no longer crashes the screen.
- A project file dft may not read, or a folder in its place, fails with exit code `7` and the file system's error. Before, dft called the file invalid JSON.
- Parallel saves of one project each use their own temporary file, and `dft new` run twice at once creates the project only once. Before, both could report success, and a save could fail or put the wrong file in place.
- A project file whose `project_name` differs from its file name now takes its name from the file. Before, a save wrote a second file under the other name.
- SIGINT, including Ctrl+C at the delete prompt, exits with `130`, and SIGTERM with `143`, as shells report a signal. Before, both exited with `1`. Ctrl+C inside the screen still quits with `0`.
- A paste keeps its text and drops control characters. Before, a paste holding one was ignored without a word.
- The screen refuses to save over a project that another dft changed or deleted since the screen opened it, and says so. Before, the last save won, and a deleted project came back.
- Saving keeps the fields dft does not know, at the project and task level. Before, it dropped them, losing a field a newer dft added.
- The screen stops tasks from nesting more than 1000 levels deep, when you create or move one. Before, it let you save a file it then refused to open.
- `dft open` counts an open only once the screen has started. Before, it counted one even when the screen could not start.
- `dft delete` that loses a race to another delete says the project was not found, with exit code `3`. Before, it failed with exit code `7`.

## 3.0.0

dft moves to [raaqimorg/dft](https://github.com/raaqimorg/dft) and is named dft everywhere. Existing projects keep working: dft 3 reads the same files.

### Renamed

- The npm package is now `@raaqimorg/dft`. It replaces `depth-first-thinking`: run `bun remove -g depth-first-thinking`, then `bun add -g @raaqimorg/dft`.
- The data folder is now `dft` instead of `depthfirst`. On its first run, dft 3 moves the old folder there, unless a `dft` folder already exists.

### Fixed

- Reopening a task now reopens every finished task above it. Before, the parent stayed done with an open task under it.
- Task titles keep their capital letters and accept any text, including Arabic and punctuation. Before, the title field lowercased letters and refused anything but ASCII letters, digits, spaces, `-`, and `_`.
- Backspace removes a whole character, including emoji.
- Pasting text into a title or search field works.
- A project can no longer take the name of a command or alias, such as `ls`, which `dft <name>` could never open.
- Search no longer returns the hidden root task.
- The move list names the top level "Top level", and shows only the tasks above each choice.

### Changed

- Every exit code has its own number; see the README. Before, several outcomes shared a code.
- Opening a project no longer rewrites its file. Open counts live in `config.json`, so the "most opened" default starts counting again from dft 3.
- `dft tree` starts with the project name instead of the internal `root` task.
- `dft tree --show-status` is gone. Status markers are on by default; `--no-status` still hides them.
- `DFT_DATA_DIR` sets the data folder.
- On Linux, copying uses `wl-copy` first, then `xclip` or `xsel`.
- Upgraded `@opentui/core` from 0.1 to 0.9 and `commander` from 11 to 15. Removed `uuid` and `semver`; Bun's `crypto.randomUUID` and `Bun.semver` replace them.
