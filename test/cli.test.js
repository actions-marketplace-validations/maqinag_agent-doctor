import fs from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { bin, fixture } from './helpers.js';

const packageVersion = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url))).version;

function cli(status, ...args) {
  const result = spawnSync(process.execPath, [bin, ...args], { encoding: 'utf8' });
  assert.ifError(result.error);
  assert.equal(result.status, status, result.stderr + result.stdout);
  return result.stdout;
}

test('help, version and invalid usage', () => {
  for (const flag of ['--help', '-h']) assert.match(cli(0, flag), /Usage/);
  for (const flag of ['--version', '-v']) assert.equal(cli(0, flag).trim(), packageVersion);
  cli(2, 'unknown');
  cli(2, 'list', '--format', 'sarif');
  cli(2, 'check', '--stric');
});

test('check text, strict, JSON, SARIF and config selection', t => {
  const { root, write } = fixture(t, { '.env': 'TEST=never-print-this' });
  const out = cli(0, 'check', root, '--no-color');
  assert.match(out, /AD007/);
  assert.doesNotMatch(out, /\x1b|never-print-this/);
  cli(1, 'check', root, '--strict');
  write('custom.json', { ignoreRules: ['AD007'] });
  cli(0, 'check', root, '--strict', '--config', 'custom.json');
  write('.mcp.json', '{}');
  const report = JSON.parse(cli(1, 'check', root, '--format', 'json'));
  assert.deepEqual(report.summary, { errors: 1, warnings: 1, info: 0 });
  assert.equal(report.rootDir, root);
  assert.equal(report.version, packageVersion);
  const sarif = JSON.parse(cli(1, 'check', root, '--format=sarif'));
  assert.equal(sarif.version, '2.1.0');
  assert.equal(sarif.runs[0].results[0].level, 'error');
  assert.equal(sarif.runs[0].results[1].level, 'warning');
  assert.equal(sarif.runs[0].results[0].locations[0].physicalLocation.artifactLocation.uri, '.mcp.json');
});

test('sync preview, check, write, list and missing source', t => {
  const { root, write } = fixture(t);
  cli(2, 'sync', root);
  write('AGENTS.md', 'Test.');
  const args = ['sync', root, '--targets', 'claude,copilot'];
  assert.match(cli(0, ...args, '--dry-run'), /Would update/);
  cli(1, ...args, '--check');
  cli(0, ...args);
  cli(0, ...args, '--check');
  assert.match(cli(0, 'list', root), /CLAUDE.md/);
  assert.equal(JSON.parse(cli(0, 'list', root, '--format=json')).instructions.length, 3);
});

test('init protects existing configuration unless forced', t => {
  const { root, read } = fixture(t);
  cli(0, 'init', root);
  assert.equal(JSON.parse(read('.agent-doctor.json')).sync.from, 'AGENTS.md');
  cli(2, 'init', root);
  cli(0, 'init', root, '--force');
});

test('check --fix reports edits and bases strict status on remaining findings', t => {
  const skill = '.agents/skills/run-tests/SKILL.md';
  const { root, read, write } = fixture(t, {
    '.env': 'VALUE=local', 'AGENTS.md': 'new', 'GEMINI.md': 'manual',
    'CLAUDE.md': '<!-- Managed by agent-doctor from AGENTS.md. Do not edit directly. -->\n\nold',
    [skill]: '---\nname: wrong\ndescription: Test\n---\nBody',
  });
  const args = ['check', root, '--fix', '--strict'];
  const report = JSON.parse(cli(1, ...args, '--format=json'));
  assert.deepEqual(report.fixed.map(f => f.ruleId).sort(), ['AD005', 'AD006', 'AD007']);
  assert.equal(read('GEMINI.md'), 'manual');
  assert.match(read('CLAUDE.md'), /new$/);
  assert.match(read(skill), /name: run-tests/);
  assert.equal(read('.gitignore'), '.env\n');
  write('GEMINI.md', 'new');
  assert.match(cli(0, ...args), /Fixed: 0/);
  const secret = 'ghp_' + 'a'.repeat(30);
  write('CLAUDE.md', read('CLAUDE.md') + '\n' + secret);
  const output = cli(1, ...args);
  assert.match(output, /AD004/);
  assert.doesNotMatch(output, new RegExp(secret));
  assert.ok(read('CLAUDE.md').endsWith(secret));
});

test('global check and list use a custom home and reject fixes', t => {
  const skill = '.claude/skills/demo/SKILL.md';
  const { root, read } = fixture(t, {
    '.env': '', 'AGENTS.md': 'first', 'CLAUDE.md': 'second',
    '.cursor/mcp.json': { servers: { demo: { command: 'node', cwd: '/Users/local/demo' }, bad: {} } },
    [skill]: '---\nname: wrong\ndescription: example\n---',
  });
  const args = ['--global', '--home', root, '--format=json'];
  const files = JSON.parse(cli(0, 'list', ...args));
  assert.deepEqual(files.mcp, ['.cursor/mcp.json']);
  assert.deepEqual(files.skills, [skill]);
  const report = JSON.parse(cli(1, 'check', ...args));
  assert.deepEqual(report.findings.map(f => f.ruleId), ['AD001', 'AD006']);
  cli(2, 'check', ...args, '--fix');
  assert.match(read(skill), /name: wrong/);
  cli(2, 'list', '--home', root);
});

test('AD008 warnings fail strict project checks only when enabled', t => {
  const { root, write } = fixture(t, {
    '.mcp.json': { servers: { demo: { command: 'node', args: ['/home/user/tool'] } } },
  });
  assert.match(cli(0, 'check', root), /AD008/);
  cli(1, 'check', root, '--strict');
  write('.agent-doctor.json', { ignoreRules: ['AD008'] });
  cli(0, 'check', root, '--strict');
});

test('init-ci generates a default workflow and requires force to replace it', t => {
  const { root, read } = fixture(t);
  const file = '.github/workflows/agent-doctor.yml';
  cli(0, 'init-ci', root);
  const original = read(file);
  assert.ok(original.includes(`maqinag/agent-doctor@v${packageVersion}`));
  assert.doesNotMatch(original, /sarif|strict|sync-check/);
  cli(2, 'init-ci', root, '--sarif');
  assert.equal(read(file), original);
  cli(0, 'init-ci', root, '--force', '--strict', '--sync-check', '--sarif');
  const yaml = read(file);
  assert.match(yaml, /strict: 'true'/);
  assert.match(yaml, /sync-check: 'true'/);
  assert.match(yaml, /github\/codeql-action\/upload-sarif@v3/);
  assert.match(yaml, /sarif_file: \$\{\{ steps\.doctor\.outputs\.sarif-file \}\}/);
});
