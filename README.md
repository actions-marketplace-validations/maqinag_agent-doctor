# agent-doctor

[![CI](https://github.com/maqinag/agent-doctor/actions/workflows/ci.yml/badge.svg)](https://github.com/maqinag/agent-doctor/actions/workflows/ci.yml)
![Node.js 20+](https://img.shields.io/badge/node-%3E%3D20-43853d)
![Zero Dependencies](https://img.shields.io/badge/dependencies-0-2ea043)
[![License MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

[简体中文](README.zh-CN.md) · [Contributing](CONTRIBUTING.md) · [Changelog](CHANGELOG.md)

**One command to audit MCP configs, catch leaked API keys, and keep AI coding rules in sync** across Codex, Claude Code, Cursor, GitHub Copilot, Windsurf, and Gemini CLI. Runs locally on Node.js 20+ with **zero dependencies** and never executes your MCP servers.

<p align="center">
  <img src="assets/demo.svg" alt="agent-doctor terminal output" width="840">
</p>

## Quick start

Audit your machine's global AI agent configs (`~/.codex`, `~/.claude`, `~/.cursor`, Windsurf, Copilot, Gemini) or the current repo right now — no install needed:

```sh
# 1. Check your own machine's global MCP & skill configs (read-only)
npx github:maqinag/agent-doctor check --global

# 2. Audit the current repository
npx github:maqinag/agent-doctor check .
```

From a source checkout, run `node bin/agent-doctor.mjs check .`. With a global npm installation, use the shorter commands below:

```sh
npm install -g github:maqinag/agent-doctor
agent-doctor check --global
agent-doctor check . --strict
agent-doctor check . --fix
agent-doctor sync . --targets claude,copilot --diff
```

## Why agent-doctor?

- **Catch leaked keys before `git push`** — Scans instructions, MCP configs (JSON & TOML, including escaped strings), and skills with automatic `[REDACTED]` output in text, JSON, and SARIF 2.1.0.
- **Find broken MCP configs offline** — Checks syntax, executables on disk/`PATH`, missing env vars (including Codex `bearer_token_env_var`, `env_http_headers`, `env_vars`), and machine-specific `/Users/...` paths without launching any server.
- **Stop rule drift across agents** — Sync `AGENTS.md` to `CLAUDE.md`, `.cursorrules`, `.github/copilot-instructions.md`, `GEMINI.md`, and `.windsurfrules` with `--diff` preview, overwrite protection, and automatic backup/rollback.
- **Drop-in GitHub Action** — Run `agent-doctor init-ci . --strict --sarif` to gate PRs and upload SARIF findings to GitHub Code Scanning.

## Commands

The directory defaults to the working directory. Paths supplied to `--config` and `--from` resolve inside the selected workspace.

```text
agent-doctor check [dir] [--nested] [--format text|json|sarif] [--strict] [--fix] [--no-color] [--config path]
agent-doctor backup list [dir]
agent-doctor rollback [dir] --latest
agent-doctor list [dir] [--nested] [--format text|json] [--config path] [--no-color]
agent-doctor check --global [--home dir] [--format text|json|sarif] [--strict]
agent-doctor list --global [--home dir] [--format text|json] [--config path]
agent-doctor init-ci [dir] [--force] [--sarif] [--strict] [--sync-check] [--nested]
agent-doctor init [dir] [--force]
agent-doctor sync [dir] [--from file] [--targets csv] [--mode full|section] [--force] [--dry-run] [--diff] [--plan] [--check] [--format text|json] [--config path] [--no-color]
agent-doctor --help | -h
agent-doctor --version | -v
```

`check` exits with **1** on errors. Add `--strict` to fail on warnings too. `sync --check` exits with **1** on drift. Success returns **0** and usage or operational errors return **2**. Text output honors `NO_COLOR`. JSON reports contain `version`, `rootDir`, `summary` and `findings`.

### Audit user configurations

Run `agent-doctor list --global` to see the files and `agent-doctor check --global` to audit them. Both default to your home directory. Use `--home ./sample-home` with either command to inspect a separate directory.

Global discovery includes `.codex/config.toml`, `.cursor/mcp.json`, `.codeium/windsurf/mcp_config.json`, `.copilot/mcp-config.json`, `.gemini/antigravity/mcp_config.json` and `skills/*/SKILL.md` under `.agents`, `.claude`, `.codex`, `.cursor`, `.gemini` and `.copilot`. It includes `.claude/settings.json`, `.claude.json` and `.gemini/settings.json` only when they contain a top-level `mcpServers` or `servers` key.

Global checks run AD001–AD004 and AD006. They skip instruction drift, Git ignore checks and machine-specific paths (AD005, AD007, AD008, AD009). Global mode is read-only. Combining `--global` and `--fix` exits with **2**.

### Safe fixes

Run `agent-doctor check . --fix` or call `checkWorkspace('.', { fix: true })`. Review the diff afterward. The audit runs again and the exit status reflects remaining findings. JSON includes a `fixed` list of rule IDs and affected paths.

- **AD007** appends missing entries for detected local files to the root `.gitignore`, creating it if needed.
- **AD005** refreshes existing configured targets with a managed header matching the configured source. Handwritten and missing targets are left alone.
- **AD006** corrects or inserts a simple frontmatter `name` for a kebab-case skill directory. Supply missing descriptions and repair malformed or ambiguous frontmatter manually.

Fix AD001–AD004, AD008 and AD009 manually. The fixer skips detected secrets and never copies them from the instruction source.

### Sync safely

Create and review `AGENTS.md` first. **By default, full sync replaces the entire contents of each selected target** with a managed comment and a copy of the source. `--dry-run` lists affected paths. `--diff` shows removed (`-`) and added (`+`) lines without writing files. Add `--check` to exit with code 1 on drift. Suspected credentials suppress the affected preview, but detection is heuristic. Keep previews out of public logs. With no configuration or overrides, sync selects all five targets.

Both sync modes preserve an existing target's UTF-8 BOM. An empty or whitespace-only source can still be previewed with `--diff`, `--dry-run` or `--check`, but sync refuses to write it even with `--force`. If the source contains NUL or the Unicode replacement character (U+FFFD), check its encoding before running sync or previewing changes.

Use `--config path` with `check`, `list` or `sync` to select a JSON file relative to the workspace. For example, `agent-doctor list . --config team.json` uses its discovery settings and `agent-doctor sync . --config team.json --plan` previews its sync settings.

For CI, run `agent-doctor sync . --check --format json`. Standard output contains one object with `from`, `status`, `drift` and `protectedFiles`. The two arrays describe the targets before any write. Status is `in-sync` for no changes, `drift` for pending changes or `updated` after a write. Only writes include a `backup` ID. Add `--diff` for redacted previews keyed by path in `diffs`. As with text output, `--check` exits 1 on drift. Errors go to stderr with exit code 2. **JSON alone does not prevent writes.**

Use `agent-doctor sync . --plan` for a read-only inventory of every selected target, with no file contents printed. It lists targets as `create`, `update`, `unchanged`, or `protected` and explains why a target is protected. Even with `--force`, a plan never writes files or creates a backup. Use `--diff` instead when you need content changes; these flags cannot be combined.

With `--plan --format json`, the existing report gains `plan: { mode, sourceState, targets }`. Each target has `target` (agent), a repository-relative `file`, `status`, and a `reason` for protected targets: `unmanaged`, `other-source`, or `shared-section`. A `sourceState` of `blank` means a real sync would refuse to write. Add `--check` if drift should fail CI; a successful plan without it exits 0. The JS API supports the same plan with `syncInstructions(dir, { plan: true })`.

| Target | Destination |
| --- | --- |
| claude | `CLAUDE.md` |
| cursor | `.cursorrules` |
| copilot | `.github/copilot-instructions.md` |
| gemini | `GEMINI.md` |
| windsurf | `.windsurfrules` |

### Shared sections and nested instructions

```sh
agent-doctor sync . --targets claude --mode section --diff
agent-doctor sync . --targets claude --mode section
agent-doctor check . --nested
agent-doctor list . --nested
```

Use `"sync": { "mode": "section", "targets": ["claude"] }` in `.agent-doctor.json` to persist this mode. The CLI overrides the configuration. In section mode, the first sync appends a shared block to handwritten text. Future syncs update only the block between standalone `<!-- agent-doctor:shared:start -->` and `<!-- agent-doctor:shared:end -->` lines. Leave the optional source comment intact. Matching full copies migrate automatically. Review edited full copies first. Duplicate, broken or fenced markers stop the batch. A different source requires `--force`. AD005 compares the shared content and can refresh an existing matching section. Preview, backup and rollback work as for full sync.

Project `--nested` (API `nested: true`) scans subdirectories for `AGENTS.md`, respecting `ignorePaths` and skipping symlinks, nested Git repositories, VCS metadata, node_modules, .venv and __pycache__. Local scopes are checked for secrets and empty content independently. They do not become sync targets. Global Codex settings without MCP declarations no longer trigger AD001. Invalid TOML and invalid server definitions still do.

### Backups and recovery

Full sync checks every selected target before writing. New files and files managed from the same source are allowed. An existing file without the matching header (including an empty file) blocks the whole batch. Review the diff before explicitly replacing it.

```sh
agent-doctor sync . --targets claude --diff
agent-doctor sync . --targets claude --force
agent-doctor backup list .
agent-doctor rollback . --latest
```

Each changed batch saves original bytes and records missing files under `~/.agent-doctor/backups/<workspace-hash>/`. Backups are local, unencrypted and retained until you remove them. Keep this directory private. Previews, checks and unchanged syncs create no backup. A write failure triggers automatic rollback. If recovery is incomplete, keep the backup and inspect the reported files.

`--latest` restores the newest active or pending batch for this workspace and removes files it created. Later edits block restoration of the entire batch. Repeating the command walks back older batches. The same protection applies to AD005 instruction updates in `check --fix`. Skill and ignore-file fixes are outside the sync backup. Avoid concurrent writers.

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
| AD001 | Error | MCP syntax, server map and a non-empty `command`, `url`, `serverUrl` (Windsurf / Antigravity) or `httpUrl` (Gemini CLI) per server |
| AD002 | Warning | Command availability on disk or PATH, including Windows PATHEXT |
| AD003 | Warning | Missing `$VAR`/`${VAR}` references in URLs, arguments, headers and environment values, plus Codex `bearer_token_env_var`, `env_http_headers` and `env_vars` |
| AD004 | Error | Likely OpenAI, Anthropic, GitHub (`ghp_`, `gho_`, `ghu_`, `ghs_`, `ghr_`, `github_pat_`), GitLab PAT, npm, Hugging Face, Google, Slack, AWS or bearer credentials and PEM private key headers |
| AD005 | Warning | Empty or inconsistent instruction copies, ignoring managed headers and line endings |
| AD006 | Error / warning | Missing skill frontmatter, name or description, or a name that differs from the kebab-case directory |
| AD007 | Warning | Unignored `.env`, `.claude/settings.local.json` or `.codex/auth.json` |
| AD008 | Warning | User-home paths in project MCP `command`, `args`, `cwd` or `env` values |
| AD009 | Warning | Potentially conflicting instructions in nested AGENTS.md files (requires `check --nested`) |

Run `agent-doctor check . --nested` to compare each directive with the nearest ancestor that specifies the same action. For example, “Do not push without approval” in `AGENTS.md` and “Automatically push code” in `app/AGENTS.md` produce a warning with both locations. Review whether the local exception is intentional. `--fix` never resolves AD009. Use `--strict` to fail on warnings, or add `AD009` to `ignoreRules` to suppress them.

AD009 matches common standalone Chinese and English instructions for Git push, Git commit and running tests. It checks prohibitions against explicit permission, requirements or automation, and approval requirements against automation. It skips sibling scopes, fenced code, quotes and HTML comments. Complex conditions, paraphrases and same-file conflicts are outside its scope. JSON includes the parent location in `related`, and SARIF uses `relatedLocations`.

For AD008, replace paths under `C:\Users\name`, `/Users/name` or `/home/name` with workspace-relative paths, executables on PATH or variables such as `${HOME}` where supported. To allow local paths, set `"ignoreRules": ["AD008"]` in `.agent-doctor.json`.

Project discovery includes the source `AGENTS.md`, the five destinations and `.cursor/rules/*.mdc`. MCP checks cover `.mcp.json`, `.cursor/mcp.json`, `.vscode/mcp.json`, `.codex/config.toml` (where `[mcp_servers]` is optional), `.codeium/windsurf/mcp_config.json`, `.copilot/mcp-config.json` and `.claude/settings.json` / `.gemini/settings.json` when they define a server map. Servers with `enabled = false` or `disabled: true` skip AD002 and AD003. AD001, AD004 and project-level AD008 still apply. Skill checks cover `skills/*/SKILL.md` under `.agents`, `.claude`, `.codex`, `.cursor`, `.gemini` and `.github`.

The built-in parsers cover common Codex TOML tables, simple YAML frontmatter and common root `.gitignore` patterns. Advanced syntax may be misclassified. Secret matching is heuristic and limited to discovered instructions, MCP files and skills. Review matches and rotate exposed credentials. Ignoring a file does not remove it from Git history.

## GitHub Actions

Run `agent-doctor init-ci .` to create `.github/workflows/agent-doctor.yml` for pushes and pull requests. Add `--strict` to fail on warnings, `--sync-check` to check instruction drift or `--sarif` to upload results. Use `agent-doctor init-ci --nested` to scan nested `AGENTS.md` files for AD009 conflicts. Replacing an existing workflow requires `--force`.

Run the composite Action on Ubuntu or Windows without an npm install. The example uploads SARIF to GitHub Code Scanning even when the audit fails. Enable Code Scanning and allow the workflow to write security events for that step.

```yaml
name: Agent audit
on: [push, pull_request]
permissions:
  contents: read
  security-events: write
  actions: read
jobs:
  audit:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: maqinag/agent-doctor@v0.6.0
        id: doctor
        with:
          path: '.'
          strict: 'true'
          format: text
          sarif-file: agent-doctor.sarif
          sync-check: 'false'
          nested: 'true'
          node-version: '22'
      - uses: github/codeql-action/upload-sarif@v3
        if: ${{ !cancelled() && steps.doctor.outputs.sarif-file != '' }}
        with:
          sarif_file: ${{ steps.doctor.outputs.sarif-file }}
```

Defaults are `path: '.'`, `format: text` (also `json` or `sarif`), Node.js 22, and all three flags off. Set `nested: 'true'` to check subdirectories for AD009 conflicts. SARIF reports both conflict locations relative to the repository root. Set `strict` to fail on warnings or `sync-check` to also run `sync --check` against your configured source and targets. The `errors` and `warnings` outputs count audit findings. The optional `sarif-file` input writes a separate SARIF 2.1.0 file relative to the checkout and returns its path as an output. Omit that input and the upload step for console-only checks.

## JavaScript API

```js
import { checkWorkspace, formatReport, initWorkspace, listWorkspace, syncInstructions } from 'agent-doctor';

const report = checkWorkspace('.');
console.log(formatReport(report, 'text'));
console.log(syncInstructions('.', { targets: ['claude'], dryRun: true }).drift);
```

Use `checkGlobal({ homeDir })` or `checkWorkspace('.', { global: true, homeDir })` for a user audit. Pass the same options to `listWorkspace` for discovery. Omit `homeDir` to use the OS default. `initCiWorkflow('.', { sarif: true, strict: true, syncCheck: true, force: false })` returns the generated workflow path.

All functions are synchronous. `listWorkspace(dir)` returns grouped paths. `initWorkspace(dir, { force: false })` returns the created config path.

[MIT](LICENSE) © 2026 maqinag
