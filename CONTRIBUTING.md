# Contributing

Use Node.js 20 or later. Clone the repository and run the following commands from its root. No npm installation is needed.

```sh
npm test
npm run self-check
```

For a focused run, use `node --test test/checks.test.js`. If an older Windows Node runner treats the test glob literally, use `node --test test/checks.test.js test/cli.test.js test/sync.test.js`.

## Adding a diagnostic

1. Choose a new AD number and implement the rule under `src/checks/`. Use built-in Node modules and keep checks read-only.
2. Register the rule in `checkWorkspace` in `src/index.js`. Call `add(ruleId, severity, file, message, line, suggestion)` with a workspace-relative path and an optional one-based line. Never include secret values in messages or errors.
3. Add tests for a failure, a valid example and likely false positives. Generate synthetic tokens and use the isolated workspace helper in `test/helpers.js`.
4. Update both rule tables and run the full suite and self-check.

Open a pull request with a short explanation, a reproducible example and the Node versions and operating systems tested. Keep changes focused and avoid committing local configurations or real credentials.
