import test from 'node:test';
import assert from 'node:assert/strict';
import { checkGlobal, checkWorkspace, listWorkspace } from '../src/index.js';
import { fixture } from './helpers.js';

test('global audit includes only user MCP and skills and runs AD001–004 and AD006', t => {
  const skills = ['.agents', '.claude', '.codex'].map(dir => dir + '/skills/demo/SKILL.md');
  const { root, write } = fixture(t, {
    'AGENTS.md': 'A', 'CLAUDE.md': 'B', '.env': 'AD_TEST_MISSING_909=hidden',
    '.mcp.json': '{', '.vscode/mcp.json': '{',
    '.codex/config.toml': "[mcp_servers.test]\ncommand = '/home/someone/missing-ad-909'",
    '.cursor/mcp.json': '{',
    '.claude/settings.json': { servers: { demo: { command: 'node', args: ['$AD_TEST_MISSING_909'] } } },
    '.claude.json': { mcpServers: {} },
    '.gemini/settings.json': { mcpServers: {} },
    [skills[0]]: 'ghp_' + 'a'.repeat(32),
    [skills[1]]: '', [skills[2]]: '',
  });
  const options = { global: true, homeDir: root };
  const files = listWorkspace('.', options);
  assert.deepEqual(files.skills, skills);
  assert.deepEqual(files.mcp.sort(), ['.claude.json', '.claude/settings.json', '.codex/config.toml',
    '.cursor/mcp.json', '.gemini/settings.json']);
  const report = checkGlobal({ homeDir: root });
  assert.deepEqual(checkWorkspace('.', options), report);
  assert.equal(report.rootDir, root);
  assert.deepEqual(report.findings.map(f => f.ruleId).sort(),
    ['AD001', 'AD002', 'AD003', 'AD004', 'AD006', 'AD006', 'AD006']);
  assert.throws(() => checkGlobal({ homeDir: root, fix: true }), /--fix.*--global/);
  for (const file of ['.claude/settings.json', '.claude.json', '.gemini/settings.json']) {
    write(file, { nested: { servers: {} }, theme: 'dark' });
  }
  assert.deepEqual(listWorkspace('.', options).mcp, ['.codex/config.toml', '.cursor/mcp.json']);
});

test('global discovery includes Windsurf, Copilot, Antigravity MCP and new skill roots', t => {
  const { root } = fixture(t, {
    '.codeium/windsurf/mcp_config.json': { mcpServers: { ok: { command: 'node' } } },
    '.copilot/mcp-config.json': { mcpServers: { ok: { command: 'node' } } },
    '.gemini/antigravity/mcp_config.json': { mcpServers: { ok: { command: 'node' } } },
    '.cursor/skills/a/SKILL.md': '---\nname: a\ndescription: ok\n---\n',
    '.gemini/skills/b/SKILL.md': '---\nname: b\ndescription: ok\n---\n',
    '.copilot/skills/c/SKILL.md': '---\nname: c\ndescription: ok\n---\n',
  });
  const files = listWorkspace('.', { global: true, homeDir: root });
  assert.deepEqual(files.mcp, [
    '.codeium/windsurf/mcp_config.json',
    '.copilot/mcp-config.json',
    '.gemini/antigravity/mcp_config.json',
  ]);
  assert.deepEqual(files.skills, [
    '.copilot/skills/c/SKILL.md',
    '.cursor/skills/a/SKILL.md',
    '.gemini/skills/b/SKILL.md',
  ]);
  assert.deepEqual(checkGlobal({ homeDir: root }).findings, []);
});
