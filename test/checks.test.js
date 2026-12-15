import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { checkWorkspace, formatReport, listWorkspace } from '../src/index.js';
import { fixture } from './helpers.js';

const ids = root => checkWorkspace(root).findings.map(f => f.ruleId);
const mcp = entry => ({ mcpServers: { sample: entry } });

test('AD001 rejects malformed configs, absent maps and incomplete entries', t => {
  const { root, write } = fixture(t);
  for (const data of ['{', {}, { servers: [] }, mcp(null), mcp({ command: ' ' })]) {
    write('.mcp.json', data);
    assert.deepEqual(ids(root), ['AD001']);
  }
  write('.mcp.json', mcp({ url: 'https://example.org' }));
  for (const text of ['[mcp_servers.bad', 'bad = xyz', '[mcp_servers.bad]\nargs = [1,',
    'model = "abc"', '[mcp_servers.bad]\ncommand = "node"\ncommand = "node"']) {
    write('.codex/config.toml', text);
    assert.deepEqual(ids(root), ['AD001']);
  }
});

test('AD001 accepts both JSON maps, nested TOML, arrays and inline tables', t => {
  const { root } = fixture(t, {
    '.cursor/mcp.json': mcp({ command: 'node' }),
    '.vscode/mcp.json': { servers: { ok: { command: 'node' } } },
    '.codex/config.toml': `model = "example"
[mcp_servers."example.com"]
command = 'node'
args = [
  "--help", # comment
]
env = { SAMPLE = "ok" }
[mcp_servers.remote]
url = "https://example.com/#section"
[mcp_servers.remote.http_headers]
key = "\${AGENT_DOCTOR_MISSING_9142}"`,
  });
  assert.deepEqual(ids(root), ['AD003']);
});

test('AD002 resolves a workspace executable and PATH including Windows extensions', t => {
  const win = process.platform === 'win32';
  const file = win ? 'tools/demo.cmd' : 'tools/demo';
  const { root, write } = fixture(t, { [file]: '' });
  fs.chmodSync(path.join(root, file), 0o755);
  const original = process.env.PATH;
  t.after(() => { process.env.PATH = original; });
  process.env.PATH = path.join(root, 'tools');
  for (const command of ['./tools/demo', 'demo', process.execPath]) {
    write('.mcp.json', mcp({ command }));
    // Node itself may be installed under the user's home directory.
    assert.deepEqual(ids(root).filter(id => id !== 'AD008'), []);
  }
  write('.mcp.json', mcp({ command: 'missing-ad-492' }));
  assert.deepEqual(ids(root), ['AD002']);
});

test('AD003 checks process and dotenv keys and deduplicates missing references', t => {
  const { root } = fixture(t, {
    '.env': 'export LOCAL_TEST=secret\n',
    '.gitignore': '.env',
    '.mcp.json': mcp({
      command: 'node', args: ['$PATH', '$LOCAL_TEST', '$MISSING_AD_923'],
      headers: { auth: 'Bearer ${MISSING_AD_923}' }, env: { token: '$OTHER_MISSING_AD_923' },
    }),
  });
  assert.deepEqual(ids(root), ['AD003', 'AD003']);
  assert.ok(!JSON.stringify(checkWorkspace(root)).includes('=secret'));
});

test('AD004 scans every artifact type and redacts all formats even on invalid JSON', t => {
  const key = 'aB43'.repeat(9);
  const secrets = ['sk-' + key, 'sk-ant-' + key, 'ghp_' + key, 'github_pat_' + key,
    'AIza' + key.slice(1), 'xoxb-' + key, 'AKIA' + 'A123'.repeat(4), 'Bearer ' + key];
  const { root } = fixture(t, {
    'AGENTS.md': secrets.join('\n'),
    '.mcp.json': 'invalid ' + secrets[0],
    '.agents/skills/tool/SKILL.md': secrets[2],
  });
  const report = checkWorkspace(root);
  assert.equal(report.findings.filter(f => f.ruleId === 'AD004').length, 10);
  for (const format of ['text', 'json', 'sarif']) {
    const out = formatReport(report, format);
    for (const secret of secrets) assert.ok(!out.includes(secret));
    assert.match(out, /REDACTED/);
  }
});

test('AD003 does not repeat a secret used as a variable name', t => {
  const key = 'ghp_' + 'abc9'.repeat(8);
  const { root } = fixture(t, { '.mcp.json': mcp({ command: 'node', args: ['$' + key] }) });
  assert.deepEqual(ids(root), ['AD004', 'AD003']);
  assert.ok(!JSON.stringify(checkWorkspace(root)).includes(key));
});

test('AD004 ignores placeholders and short examples', t => {
  const { root } = fixture(t, {
    'AGENTS.md': 'sk-xxxx sk-' + 'x'.repeat(30) + ' YOUR_API_KEY Bearer ${TOKEN} sk-YOUR_API_KEY_GOES_HERE',
  });
  assert.deepEqual(ids(root), []);
});

test('AD005 compares normalized instructions and detects empty copies', t => {
  const { root, write } = fixture(t, { 'AGENTS.md': 'hello\n', 'CLAUDE.md': 'hello\r\n' });
  assert.deepEqual(ids(root), []);
  write('CLAUDE.md', '');
  write('.cursor/rules/more.mdc', 'different');
  assert.deepEqual(ids(root), ['AD005', 'AD005']);
});

test('AD006 validates frontmatter, required fields, casing and directory', t => {
  const { root, write } = fixture(t);
  const skill = '.claude/skills/my-tool/SKILL.md';
  for (const [body, level] of [
    ['# Missing', 'error'], ['---\nname: my-tool\n---', 'error'],
    ['---\ndescription: test\n---', 'error'], ['---\nname: Other\ndescription: test\n---', 'warn'],
    ['---\nname: other\ndescription: test\n---', 'warn'],
  ]) {
    write(skill, body);
    assert.deepEqual(ids(root), ['AD006']);
    assert.equal(checkWorkspace(root).findings[0].severity, level);
  }
  write(skill, "---\r\nname: 'my-tool'\r\ndescription: >\r\n  A useful tool\r\n---\r\n");
  assert.deepEqual(ids(root), []);
});

test('AD007 handles anchored patterns, folders, wildcards and negation', t => {
  const { root, write } = fixture(t, {
    '.env': '', '.claude/settings.local.json': {}, '.codex/auth.json': {},
  });
  assert.deepEqual(ids(root), ['AD007', 'AD007', 'AD007']);
  write('.gitignore', '/.env*\n.claude/\n**/auth.json');
  assert.deepEqual(ids(root), []);
  write('.gitignore', '*.json\n.env\n!.env');
  assert.deepEqual(ids(root), ['AD007']);
});

test('local config filters rules and discovery paths', t => {
  const { root } = fixture(t, {
    '.agent-doctor.json': { ignoreRules: ['AD007'], ignorePaths: ['.codex/skills/**', '.cursor'] },
    '.env': '', '.codex/skills/test/SKILL.md': '', '.cursor/mcp.json': '{}',
  });
  assert.deepEqual(listWorkspace(root).skills, []);
  assert.deepEqual(ids(root), []);
});

test('AD008 detects per-user paths across project formats without printing values', t => {
  const { root, write } = fixture(t, {
    '.mcp.json': mcp({ command: 'C:\\Users\\private-name\\bin\\demo.exe' }),
    '.cursor/mcp.json': mcp({ command: 'node', args: ['/Users/private-name/main.js'] }),
    '.vscode/mcp.json': { servers: { demo: { command: 'node', cwd: '/home/private-name/demo' } } },
    '.codex/config.toml': "[mcp_servers.demo]\ncommand = 'node'\nenv = { DIR = 'D:/Users/private-name/data' }",
  });
  const warnings = checkWorkspace(root).findings.filter(f => f.ruleId === 'AD008');
  assert.equal(warnings.length, 4);
  for (const warning of warnings) {
    assert.equal(warning.severity, 'warn');
    assert.match(warning.suggestion, /\$\{HOME\}/);
    assert.doesNotMatch(warning.message, /private-name/);
  }
  write('.agent-doctor.json', { ignoreRules: ['AD008'] });
  assert.ok(!ids(root).includes('AD008'));
});

test('AD008 permits portable paths, system paths and normal commands', t => {
  const { root } = fixture(t, { '.mcp.json': mcp({
    command: 'node', args: ['tools/run.js', '${HOME}/bin', './home/user', '/usr/bin/node'],
    cwd: '../demo', env: { DIR: 'C:/Program Files/tools' }, headers: { sample: '/home/user/demo' },
  }) });
  assert.ok(!ids(root).includes('AD008'));
});
