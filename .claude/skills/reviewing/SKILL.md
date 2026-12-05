---
name: reviewing
description: Use when the user asks for a review of anything in this repo (a diff, branch, commit, PR, plan, or finished task), including "review this", "look it over", "sanity check", or "does this look right".
---

# Reviewing

One light pass, by you, in this session: read the change, find what is wrong, say it plainly.

It replaces `superpowers:requesting-code-review`, the `code-review` and `simplify` skills, and any subagent or workflow review. Use those only when the user names them.

## The pass

1. Get the change (`git diff`, `git diff main...HEAD`, `gh pr diff <n>`, or the named file). Read it once, with just enough surrounding code to follow it.
2. Ask five questions:
   - Is the data safe? A project file stays readable by dft 1 and 2, no write can lose a task, and no test or check reaches the real data folder.
   - Does it work? Wrong logic, a missed edge case, a broken command or key.
   - Does it break what works? A command, an alias, a key, an exit code, the data folder.
   - Is it in good taste? Needless abstraction, clever code, a new dependency a Bun built-in could replace, logic in `app.ts` that belongs in a pure module.
   - Does it follow the repo rules? The rules in `AGENTS.md`, a test for each change, and `README.md` and `CHANGELOG.md` kept current.
3. Confirm a finding with one quick check (a grep, a test, `DFT_DATA_DIR=/tmp/dft bun src/cli.ts ...`) if needed. Then stop.

## The output

- A one-line verdict: "Ship it", "Ship after fixing X", or "No, because Y".
- The problems that matter, most serious first, each as `file:line` and one sentence on what breaks. Usually zero to five.
- Report, do not fix, unless the user asked for fixes.

Blunt about the code, never about the person.
