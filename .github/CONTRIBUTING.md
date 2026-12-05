# Contributing

## Start with an issue

Every pull request links to an [issue](https://github.com/raaqimorg/dft/issues). For a bug, say what happened, what you expected, and how to reproduce it. For a security vulnerability, see [SECURITY.md](SECURITY.md) instead.

For a larger change, agree on the approach in the issue before you write code, so your work is not wasted. Keep each pull request to one concern.

## Making changes

1. Fork the repo and create a branch off `main`.
2. Run `bun install`. It also turns on the git hooks in `.githooks/`.
3. Make the change, with a test for new behavior or a fixed bug. [`AGENTS.md`](../AGENTS.md) describes the layout and the rules.
4. Run `bun run ci`. GitHub Actions runs the same gate on every push and pull request.
5. Update `README.md` if you changed a command, a key, or a file location, and add a line to `CHANGELOG.md`.
6. Open the pull request with `Closes #<issue>` in its description.

Test against a throwaway folder, never your real projects: `DFT_DATA_DIR=/tmp/dft bun src/cli.ts list`.

## Keeping your email private

Every commit carries an author email, and a push publishes it. To make this clone commit only with an address you choose, such as a GitHub no-reply address:

1. Set it for this clone only: `git config --local user.email <address>`.
2. Turn on the guard: `git config --local dft.allowedEmail "$(git config --local user.email)"`. The git hooks then refuse any commit or push whose author, committer, or `Co-authored-by:` address differs. The address stays in `.git/config` and is never committed.
3. On GitHub, under Settings, then Emails, turn on "Keep my email addresses private" and "Block command line pushes that expose my email".

## License

By contributing, you agree that your contributions are licensed under the project's [MIT license](../LICENSE).
