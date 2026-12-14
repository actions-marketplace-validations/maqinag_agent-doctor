# agent-doctor

[![CI](https://github.com/maqinag/agent-doctor/actions/workflows/ci.yml/badge.svg)](https://github.com/maqinag/agent-doctor/actions/workflows/ci.yml)
![Node.js 20+](https://img.shields.io/badge/node-%3E%3D20-43853d)
[![License MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

[简体中文](README.zh-CN.md) · [Contributing](CONTRIBUTING.md)

Audit the AI coding agent files in a repository and keep instructions consistent across Codex, Claude Code, Cursor, GitHub Copilot, Windsurf and Gemini CLI. Runs locally on Node.js 20+ with zero dependencies.

## Quick start

From a source checkout, run `node bin/agent-doctor.mjs check .`. No install step is required. For the npm release, use either `npx agent-doctor check .` or a global installation.

```sh
npm install -g agent-doctor
agent-doctor list .
agent-doctor check . --strict
agent-doctor init .
agent-doctor sync . --targets claude,copilot --dry-run
```

## Features

- Discover project instructions, MCP servers, skills and local overrides without crawling the whole repository.
- Check executable paths and environment references without starting MCP servers. Only variable names are read from dotenv assignments for matching.
- Flag likely credentials with a file, line and redaction marker. Export text, JSON or SARIF 2.1.0.
- Preview instruction changes locally and enforce consistency in CI.

## Commands

The directory defaults to the working directory. Paths supplied to `--config` and `--from` resolve inside the selected workspace.

```text
agent-doctor check [dir] [--format text|json|sarif] [--strict] [--no-color] [--config path]
agent-doctor list [dir] [--format text|json] [--no-color]
agent-doctor init [dir] [--force]
agent-doctor sync [dir] [--from file] [--targets csv] [--dry-run] [--check] [--no-color]
agent-doctor --help | -h
agent-doctor --version | -v
```

`check` exits with **1** on errors. Add `--strict` to fail on warnings too. `sync --check` exits with **1** on drift. Success returns **0** and usage or operational errors return **2**. Text output honors `NO_COLOR`. JSON reports contain `version`, `rootDir`, `summary` and `findings`.

### Sync safely

Create and review `AGENTS.md` first. **Sync replaces the entire contents of each selected target** with a managed comment and a copy of the source. Both `--dry-run` and `--check` leave files untouched. With no configuration or overrides, sync selects all five targets.

| Target | Destination |
| --- | --- |
| claude | `CLAUDE.md` |
| cursor | `.cursorrules` |
| copilot | `.github/copilot-instructions.md` |
| gemini | `GEMINI.md` |
| windsurf | `.windsurfrules` |

`init` creates `.agent-doctor.json`. Use `--force` to reset an existing configuration. This example narrows sync to two targets and excludes specialized Cursor rules from the audit.

```json
{
  "ignoreRules": [],
  "ignorePaths": [".cursor/rules/**"],
  "sync": { "from": "AGENTS.md", "targets": ["claude", "copilot"] }
}
```

`ignoreRules` accepts rule IDs. `ignorePaths` matches workspace-relative paths with `*`, `?` and `**`. It controls discovery and auditing. Configure sync separately with `sync.targets`. CLI options override sync settings.

## Diagnostics

| Rule | Severity | What to check |
| --- | --- | --- |
| AD001 | Error | MCP syntax, server map and each server's `command` or `url` |
| AD002 | Warning | Command availability on disk or PATH, including Windows PATHEXT |
| AD003 | Warning | Missing `$VAR` or `${VAR}` references in arguments, headers or environment |
| AD004 | Error | Likely OpenAI, Anthropic, GitHub, Google, Slack, AWS or bearer credentials |
| AD005 | Warning | Empty or inconsistent instruction copies, ignoring managed headers and line endings |
| AD006 | Error / warning | Missing skill frontmatter, name or description, or a name that differs from the kebab-case directory |
| AD007 | Warning | Unignored `.env`, `.claude/settings.local.json` or `.codex/auth.json` |

Discovery includes the source `AGENTS.md`, the five destinations and `.cursor/rules/*.mdc`. MCP checks cover `.mcp.json`, `.cursor/mcp.json`, `.vscode/mcp.json` and `.codex/config.toml`. Skill checks cover `skills/*/SKILL.md` under `.agents`, `.claude` and `.codex`.

The built-in parsers cover common Codex TOML tables, simple YAML frontmatter and common root `.gitignore` patterns. Advanced syntax may be misclassified. Secret matching is heuristic and limited to discovered instructions, MCP files and skills. Review matches and rotate exposed credentials. Ignoring a file does not remove it from Git history.

## GitHub Actions

For a checkout of this project, use the following steps. In another repository, replace the last step with `npx --yes agent-doctor@0.1.0 check . --strict` once that release is published.

```yaml
name: Agent audit
on: [push, pull_request]
jobs:
  audit:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: node bin/agent-doctor.mjs check . --strict
```

## JavaScript API

```js
import { checkWorkspace, formatReport, initWorkspace, listWorkspace, syncInstructions } from 'agent-doctor';

const report = checkWorkspace('.');
console.log(formatReport(report, 'text'));
console.log(syncInstructions('.', { targets: ['claude'], dryRun: true }).drift);
```

All functions are synchronous. `listWorkspace(dir)` returns grouped paths. `initWorkspace(dir, { force: false })` returns the created config path.

[MIT](LICENSE) © 2026 maqinag
