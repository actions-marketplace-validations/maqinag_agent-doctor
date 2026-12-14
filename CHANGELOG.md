# Changelog

## v0.2.0

- Added a reusable composite GitHub Action with audit counts, optional sync checks and SARIF 2.1.0 output for Code Scanning.
- Added `check --fix` and `checkWorkspace(dir, { fix: true })` for managed instruction drift (AD005), simple skill names (AD006) and missing ignore entries (AD007). Reports list edits and show remaining findings after a second audit.
- Included configured instruction sources in drift checks. Added local Action CI coverage and English and Chinese setup examples.

## v0.1.0

- Introduced the dependency-free Node.js CLI and JavaScript API for discovering and auditing agent configurations, MCP servers, instructions, skills and local files.
- Added diagnostics AD001–AD007, credential redaction, strict mode, text, JSON and SARIF reports.
- Added configuration initialization and instruction sync with preview and check modes.
