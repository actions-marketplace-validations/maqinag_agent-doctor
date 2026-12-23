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
    'mcp_servers = "bad"', '[mcp_servers.bad]\ncommand = "node"\ncommand = "node"']) {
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

test('AD002 expands command variables and skips unresolved commands', t => {
  const { root, write } = fixture(t, { '.gitignore': '.env' });
  const original = process.env.AD_TEST_BIN;
  t.after(() => {
    if (original === undefined) delete process.env.AD_TEST_BIN;
    else process.env.AD_TEST_BIN = original;
  });
  const findings = () => ids(root).filter(id => id !== 'AD008');
  for (const command of ['$AD_TEST_BIN', '${AD_TEST_BIN}', '${env:AD_TEST_BIN}']) {
    write('.mcp.json', mcp({ command }));
    process.env.AD_TEST_BIN = process.execPath;
    assert.deepEqual(findings(), []);
    process.env.AD_TEST_BIN = path.join(root, 'missing');
    assert.deepEqual(findings(), ['AD002']);
  }
  process.env.AD_TEST_BIN = '';
  assert.deepEqual(findings(), []);
  delete process.env.AD_TEST_BIN;
  assert.deepEqual(findings(), ['AD003']);
  write('.env', 'AD_TEST_BIN=missing\n');
  assert.deepEqual(findings(), []);
});

test('AD002 ignores empty PATH entries when searching for bare commands', t => {
  const { root } = fixture(t, { demo: '', '.mcp.json': mcp({ command: 'demo' }) });
  fs.chmodSync(path.join(root, 'demo'), 0o755);
  const original = process.env.PATH;
  t.after(() => {
    if (original === undefined) delete process.env.PATH;
    else process.env.PATH = original;
  });
  for (const value of ['', '""', path.dirname(process.execPath) + path.delimiter]) {
    process.env.PATH = value;
    assert.deepEqual(ids(root), ['AD002']);
  }
});

test('AD003 checks command and cwd including env-prefixed references', t => {
  const { root } = fixture(t, { '.mcp.json': mcp({
    command: '${env:AD_MISSING_BIN_923}/demo', cwd: '$AD_MISSING_DIR_923',
  }) });
  assert.deepEqual(ids(root), ['AD003', 'AD003']);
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

test('MCP labels show safe names and number secret or malformed keys', t => {
  const secret = 'ghp_' + 'Ab12'.repeat(8);
  const limit = 'a'.repeat(48);
  const names = ['remote', 'prefix_' + secret, '', 'bad\nkey', 'bad\x1b', 'bad\u2028key', limit + 'a', limit];
  const server = { url: 'https://example.com', args: ['$AD_MISSING_LABEL_TEST'] };
  const { root } = fixture(t, { '.mcp.json': { servers: Object.fromEntries(names.map(name => [name, server])) } });
  const report = checkWorkspace(root);
  const labels = ['"remote"', '#2', '#3', '#4', '#5', '#6', '#7', '"' + limit + '"'];
  assert.deepEqual(report.findings.map(f => f.message),
    labels.map(label => 'Server ' + label + ' references an unset variable AD_MISSING_LABEL_TEST.'));
  for (const format of ['text', 'json', 'sarif']) assert.ok(!formatReport(report, format).includes(secret));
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

test('AD008 detects per-user paths in flag values', t => {
  const { root, write } = fixture(t);
  for (const arg of ['--config=/Users/private-name/app.json', '--dir=C:\\Users\\private-name\\app']) {
    write('.mcp.json', mcp({ command: 'node', args: [arg] }));
    assert.deepEqual(ids(root), ['AD008']);
  }
});

test('AD008 permits portable paths, system paths and normal commands', t => {
  const { root } = fixture(t, { '.mcp.json': mcp({
    command: 'node', args: ['tools/run.js', '${HOME}/bin', './home/user', '/usr/bin/node', 'https://example.com/Users/demo'],
    cwd: '../demo', env: { DIR: 'C:/Program Files/tools' }, headers: { sample: '/home/user/demo' },
  }) });
  assert.ok(!ids(root).includes('AD008'));
});

test('AD003 redacts credentials embedded in variable names in every format', t => {
  const secret = 'ghp_' + 'abc9'.repeat(8);
  const key = 'PREFIX_' + secret + '_SUFFIX';
  const { root } = fixture(t, { '.mcp.json': mcp({ command: 'node', args: ['$' + key] }) });
  const report = checkWorkspace(root);
  assert.match(report.findings.find(f => f.ruleId === 'AD003').message, /variable \[REDACTED\]/);
  for (const format of ['text', 'json', 'sarif']) {
    const out = formatReport(report, format);
    assert.ok(!out.includes(secret));
    assert.match(out, /\[REDACTED\]/);
  }
});

test('AD004 scans decoded JSON and TOML keys and nested values without repeating plain matches', t => {
  const { root, write } = fixture(t);
  const secret = 'ghp_' + 'abc9'.repeat(8);
  const escaped = '\\u0067' + secret.slice(1);
  for (const value of [escaped, secret]) {
    write('.mcp.json', '{"servers":{"x":{"command":"node","args":[{"nested":["' + value + '"]}]}}}');
    write('.codex/config.toml', '[mcp_servers.x]\ncommand="node"\nargs=[{ nested = ["' + value + '"] }]');
    const report = checkWorkspace(root);
    assert.deepEqual(report.findings.map(f => [f.ruleId, f.file, f.line]), [
      ['AD004', '.mcp.json', value === secret ? 1 : undefined],
      ['AD004', '.codex/config.toml', value === secret ? 3 : undefined],
    ]);
    for (const format of ['text', 'json', 'sarif']) {
      const out = formatReport(report, format);
      assert.ok(!out.includes(secret) && !out.includes(escaped));
      assert.match(out, /\[REDACTED\]/);
    }
  }
  write('.mcp.json', '{"servers":{"' + escaped + '":{"command":"node"}}}');
  write('.codex/config.toml', '[mcp_servers."' + escaped + '"]\ncommand="node"');
  assert.deepEqual(ids(root), ['AD004', 'AD004']);
  write('.codex/config.toml', 'bad = "' + secret + '"\n[');
  write('.mcp.json', mcp({ command: 'node' }));
  assert.deepEqual(ids(root), ['AD004', 'AD001']);
});

test('Codex config.toml allows absent mcp_servers, disabled servers and Codex env fields', t => {
  const { root, write } = fixture(t, {
    '.codex/config.toml': 'model = "gpt-5.4"\nsandbox_mode = "workspace-write"\n',
  });
  assert.deepEqual(ids(root), []);
  write('.codex/config.toml', `model = "gpt-5.4"
[mcp_servers.off]
command = "missing-disabled-ad-9142"
args = ["$MISSING_DISABLED_9142"]
enabled = false

[mcp_servers.remote]
url = "https://example.com/mcp"
bearer_token_env_var = "MISSING_BEARER_9142"
env_http_headers = { "X-Api-Key" = "MISSING_HEADER_9142" }

[mcp_servers.local]
command = "node"
env_vars = ["PATH", "MISSING_FWD_9142"]`);
  assert.deepEqual(ids(root), ['AD003', 'AD003', 'AD003']);
});

test('project discovery covers Windsurf, Copilot, Cursor, Gemini and conditional settings', t => {
  const { root } = fixture(t, {
    '.codeium/windsurf/mcp_config.json': mcp({ command: 'node' }),
    '.copilot/mcp-config.json': mcp({ command: 'node' }),
    '.claude/settings.json': { theme: 'dark' },
    '.gemini/settings.json': { mcpServers: { ok: { command: 'node' } } },
    '.cursor/skills/a/SKILL.md': '---\nname: a\ndescription: ok\n---\n',
    '.gemini/skills/b/SKILL.md': '---\nname: b\ndescription: ok\n---\n',
    '.github/skills/c/SKILL.md': '---\nname: c\ndescription: ok\n---\n',
  });
  const files = listWorkspace(root);
  assert.deepEqual(files.mcp, [
    '.codeium/windsurf/mcp_config.json',
    '.copilot/mcp-config.json',
    '.gemini/settings.json',
  ]);
  assert.deepEqual(files.skills, [
    '.cursor/skills/a/SKILL.md',
    '.gemini/skills/b/SKILL.md',
    '.github/skills/c/SKILL.md',
  ]);
  assert.deepEqual(ids(root), []);
});

test('MCP URL aliases satisfy AD001 and share AD003 reference checks', t => {
  const { root, write } = fixture(t);
  for (const field of ['url', 'serverUrl', 'httpUrl']) {
    for (const value of ['  ', 42]) {
      write('.mcp.json', mcp({ [field]: value }));
      assert.deepEqual(ids(root), ['AD001']);
    }
    write('.mcp.json', mcp({ [field]: 'https://$AD_TEST_HOST/${AD_TEST_PATH}', args: ['$AD_TEST_HOST'] }));
    const findings = checkWorkspace(root).findings;
    assert.deepEqual(findings.map(f => f.ruleId), ['AD003', 'AD003']);
    assert.match(findings[1].message, /AD_TEST_PATH/);
    write('.mcp.json', mcp({ [field]: 'https://example.org' }));
    assert.deepEqual(ids(root), []);
  }
});

test('disabled MCP servers skip only executable and variable checks', t => {
  const { root, write } = fixture(t);
  for (const flag of [{ disabled: true }, { enabled: false }]) {
    write('.mcp.json', mcp({ ...flag, command: '/home/example/missing', args: ['$AD_TEST_MISSING'],
      env: { TOKEN: 'npm_' + 'a'.repeat(20) } }));
    assert.deepEqual(ids(root).sort(), ['AD004', 'AD008']);
    write('.mcp.json', mcp({ ...flag, url: ' ' }));
    assert.deepEqual(ids(root), ['AD001']);
  }
  write('.mcp.json', mcp({ disabled: 'true', command: 'ad-missing-executable', url: '$AD_TEST_HOST' }));
  assert.deepEqual(ids(root).sort(), ['AD002', 'AD003']);
});

test('AD004 detects additional tokens and PEM headers without flagging examples', t => {
  const { root, write } = fixture(t);
  const prefixes = ['ghp_', 'gho_', 'ghu_', 'ghs_', 'ghr_', 'glpat-', 'npm_', 'hf_'];
  const secrets = prefixes.map(prefix => prefix + 'Ab12'.repeat(5));
  secrets.push('glpat-' + 'Ab_-'.repeat(5), '-----BEGIN PRIVATE KEY-----',
    'key: -----BEGIN RSA PRIVATE KEY-----', '-----BEGIN OPENSSH PRIVATE KEY-----');
  write('AGENTS.md', secrets.join('\n'));
  const findings = checkWorkspace(root).findings;
  assert.deepEqual(findings.map(f => [f.ruleId, f.line]), secrets.map((_, i) => ['AD004', i + 1]));
  for (const secret of secrets) assert.ok(!JSON.stringify(findings).includes(secret));
  const examples = prefixes.flatMap(prefix => ['x'.repeat(25), 'YOUR_TOKEN_GOES_HERE_123',
    'REPLACE_ME_WITH_A_TOKEN', '<token>', 'a'.repeat(19)].map(value => prefix + value));
  write('AGENTS.md', [...examples, '-----BEGIN PUBLIC KEY-----', ...secrets.slice(0, 8).map(x => '_' + x)].join('\n'));
  assert.deepEqual(ids(root), []);
});
