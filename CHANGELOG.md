# Changelog

## v0.6.0

- Accepted MCP serverUrl and httpUrl alongside url and checked all three for unset variables. Servers marked disabled: true now skip AD002 and AD003.
- Added the nested Action input and init-ci --nested for AD009 conflict checks. SARIF now resolves both conflict locations relative to the repository root.
- Added --config to list and sync for consistent project configuration selection.
- Expanded AD004 to cover additional GitHub tokens, GitLab PATs, npm and Hugging Face tokens, and PEM private key headers.

## v0.5.0

- Displayed safe MCP server names (e.g. `Server "docs"`) in AD001–AD003 and AD008 diagnostics, falling back to numbered labels when names look like credentials or contain control characters.
- Added read-only `sync --plan` with per-target status and protected-target reasons in text or JSON without creating backups.
- Added comprehensive regression tests for `AD009` multilingual nested-instruction conflicts, `sync --mode section`, and `sync --format json`.

## v0.4.0

- Allowed `.codex/config.toml` without an `[mcp_servers]` table (still validating TOML syntax and scanning secrets).
- Added AD003 checks for Codex `bearer_token_env_var`, `env_http_headers` and `env_vars`, and skipped AD002/AD003 for disabled servers (`enabled = false`).
- Expanded MCP and skill discovery for Windsurf (`.codeium/windsurf/mcp_config.json`), GitHub Copilot (`.copilot/mcp-config.json`, `.copilot/skills`, `.github/skills`), Cursor (`.cursor/skills`), Gemini CLI / Antigravity (`.gemini/skills`, `.gemini/antigravity/mcp_config.json`) and project-level `.claude/settings.json` / `.gemini/settings.json` server maps.
- Hardened secret scanning for decoded JSON/TOML values and embedded variable names, and blocked syncing or auditing sensitive local files via `sync.from`.
- Added terminal demo and social preview graphics (`assets/demo.svg`, `assets/social-preview.svg`) and refreshed English and Chinese READMEs.

## v0.3.0

- Added read-only global MCP and skill discovery with `check --global`, `list --global`, `--home` and `checkGlobal()`.
- Added AD008 warnings for machine-specific home paths in project MCP configurations.
- Added `init-ci` and `initCiWorkflow()` with optional strict checks, sync checks and SARIF upload.
- Added Node.js 24 to CI, a security policy and issue and pull request templates. CLI and report versions now follow package.json.

## v0.2.1

- Renamed the GitHub Action to **Agent Doctor Audit** for the Marketplace.

## v0.2.0

- Added a reusable composite GitHub Action with audit counts, optional sync checks and SARIF 2.1.0 output for Code Scanning.
- Added `check --fix` and `checkWorkspace(dir, { fix: true })` for managed instruction drift (AD005), simple skill names (AD006) and missing ignore entries (AD007). Reports list edits and show remaining findings after a second audit.
- Included configured instruction sources in drift checks. Added local Action CI coverage and English and Chinese setup examples.

## v0.1.0

- Introduced the dependency-free Node.js CLI and JavaScript API for discovering and auditing agent configurations, MCP servers, instructions, skills and local files.
- Added diagnostics AD001–AD007, credential redaction, strict mode, text, JSON and SARIF reports.
- Added configuration initialization and instruction sync with preview and check modes.
