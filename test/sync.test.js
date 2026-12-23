import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { checkWorkspace, listBackups, syncInstructions } from '../src/index.js';
import { bin, fixture } from './helpers.js';

const files = ['CLAUDE.md', '.cursorrules', '.github/copilot-instructions.md', 'GEMINI.md', '.windsurfrules'];

test('dry run and check report drift without creating target directories', t => {
  const { root } = fixture(t, { 'AGENTS.md': 'Run tests.' });
  for (const options of [{ dryRun: true }, { check: true }]) {
    assert.deepEqual(syncInstructions(root, options).drift, files);
    assert.deepEqual(fs.readdirSync(root), ['AGENTS.md']);
  }
});

test('sync writes all mappings with one header, then detects only changed files', t => {
  const { root, write, read } = fixture(t, { 'AGENTS.md': 'Run tests.\n' });
  assert.deepEqual(syncInstructions(root).drift, files);
  for (const file of files) {
    assert.equal(read(file), '<!-- Managed by agent-doctor from AGENTS.md. Do not edit directly. -->\n\nRun tests.\n');
  }
  assert.deepEqual(checkWorkspace(root).findings, []);
  assert.deepEqual(syncInstructions(root, { check: true }).drift, []);
  write('GEMINI.md', 'different');
  assert.deepEqual(syncInstructions(root, { check: true }).drift, ['GEMINI.md']);
  assert.equal(read('GEMINI.md'), 'different');
});

test('sync uses config defaults and explicit overrides', t => {
  const { root, read } = fixture(t, {
    '.agent-doctor.json': { sync: { from: 'docs/source.md', targets: ['cursor'] } },
    'docs/source.md': 'first', 'AGENTS.md': 'second',
  });
  assert.deepEqual(syncInstructions(root).drift, ['.cursorrules']);
  assert.match(read('.cursorrules'), /from docs\/source\.md/);
  assert.deepEqual(syncInstructions(root, { from: 'AGENTS.md', targets: 'claude, gemini' }).drift,
    ['CLAUDE.md', 'GEMINI.md']);
  assert.match(read('CLAUDE.md'), /second$/);
});

test('invalid target lists fail before writes or backups', t => {
  const { root } = fixture(t, { 'AGENTS.md': 'source' });
  for (const targets of [123, {}, [], new Array(1), [['claude']], ['claude', null]]) {
    assert.throws(() => syncInstructions(root, { targets }), /Choose targets/);
    assert.deepEqual(fs.readdirSync(root), ['AGENTS.md']);
    assert.deepEqual(listBackups(root), []);
  }
  assert.deepEqual(syncInstructions(root, { targets: 'claude, gemini' }).drift, ['CLAUDE.md', 'GEMINI.md']);
});

test('custom config cannot be the sync source in any mode', t => {
  const { root, write } = fixture(t);
  for (const from of [undefined, 'team.json', './team.json']) {
    write('team.json', { private: 'never-print-this', sync: { from: from ? 'AGENTS.md' : 'team.json', targets: ['claude'] } });
    for (const mode of [{}, { diff: true }, { check: true }, { dryRun: true }, { plan: true }]) {
      for (const force of [false, true]) {
        assert.throws(() => syncInstructions(root, { config: 'team.json', from, ...mode, force }), error => {
          assert.match(error.message, /Configuration file cannot be the sync source/i);
          assert.doesNotMatch(error.message, /never-print-this/);
          return true;
        });
      }
    }
  }
  assert.deepEqual(fs.readdirSync(root), ['team.json']);
  assert.deepEqual(listBackups(root), []);
});

test('a custom config target blocks the entire sync even with force', t => {
  const { root, read } = fixture(t, { 'AGENTS.md': 'source', 'CLAUDE.md': '{}' });
  for (const force of [false, true]) {
    assert.throws(() => syncInstructions(root, { config: 'CLAUDE.md', targets: ['gemini', 'claude'], force }),
      /Configuration file cannot be a sync target/i);
    assert.equal(read('CLAUDE.md'), '{}');
    assert.throws(() => read('GEMINI.md'), { code: 'ENOENT' });
    assert.deepEqual(listBackups(root), []);
  }
});

test('sync rejects case and Win32 aliases of sources, targets and configs', t => {
  if (!['win32', 'darwin'].includes(process.platform)) return t.skip();
  const { root } = fixture(t, { 'AGENTS.md': 'source', 'claude.md': '{}', 'TEAM.JSON': '{}' });
  const sync = options => syncInstructions(root, { targets: ['claude'], force: true, ...options });
  assert.throws(() => sync({ from: 'claude.md' }), /Source cannot also be a target/i);
  assert.throws(() => sync({ config: 'TEAM.JSON', from: 'team.json' }), /Configuration file cannot be the sync source/i);
  assert.throws(() => sync({ config: 'claude.md' }), /Configuration file cannot be a sync target/i);
  if (process.platform === 'win32') {
    assert.throws(() => sync({ from: 'claude.md.' }), /Source cannot also be a target/i);
    for (const from of ['team.json ', 'team.json::$DATA']) {
      assert.throws(() => sync({ config: 'TEAM.JSON', from }), /Configuration file cannot be the sync source/i);
    }
  }
  assert.deepEqual(listBackups(root), []);
});

test('a hard-linked target cannot overwrite the source', t => {
  const { root, read } = fixture(t, { 'AGENTS.md': 'original' });
  try {
    fs.linkSync(path.join(root, 'AGENTS.md'), path.join(root, 'CLAUDE.md'));
  } catch (err) {
    if (err && ['EPERM', 'EXDEV', 'ENOSYS', 'ENOTSUP'].includes(err.code)) {
      t.skip(`Hard links not permitted in this environment (${err.code})`);
      return;
    }
    throw err;
  }
  assert.throws(() => syncInstructions(root), /hard link/);
  assert.equal(read('AGENTS.md'), 'original');
});

test('bad targets and source collisions fail before any writes', t => {
  const { root, read } = fixture(t, { 'AGENTS.md': 'one', 'GEMINI.md': 'two' });
  assert.throws(() => syncInstructions(root, { targets: 'gemini,unknown' }));
  assert.throws(() => syncInstructions(root, { from: 'GEMINI.md' }));
  assert.throws(() => syncInstructions(root, { from: '../outside' }));
  assert.equal(read('GEMINI.md'), 'two');
  assert.equal(fs.readdirSync(root).length, 2);
});

test('sensitive sources are rejected before every preview or write, even with force', t => {
  const { root, write } = fixture(t);
  for (const from of ['.env', './.env', '.ENV', 'docs/../.env.local', '.codex/auth.json',
    '.claude/settings.local.json', 'sub/.env.production', '.gitignore']) {
    write(from, 'PRIVATE=never-print-this');
    for (const ignorePaths of [[], [from]]) {
      write('.agent-doctor.json', { ignorePaths, sync: { from, targets: ['claude'] } });
      for (const mode of [{}, { diff: true }, { check: true }, { dryRun: true }, { plan: true }]) {
        for (const force of [false, true]) {
          assert.throws(() => syncInstructions(root, { ...mode, force }), error => {
            assert.match(error.message, /sensitive/i);
            assert.doesNotMatch(error.message, /never-print-this/);
            return true;
          });
        }
      }
    }
  }
  assert.throws(() => syncInstructions(root, { from: '.agent-doctor.json' }), /sensitive/i);
  if (process.platform === 'win32') {
    for (const from of ['.env ', '.codex/auth.json.', '.env::$DATA']) {
      assert.throws(() => syncInstructions(root, { from, force: true }), /sensitive/i);
    }
  }
  for (const flags of [[], ['--diff'], ['--check'], ['--dry-run'], ['--plan']]) {
    const result = spawnSync(process.execPath, [bin, 'sync', root, '--from', './.env', '--force', ...flags],
      { encoding: 'utf8' });
    assert.ifError(result.error);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /sensitive/i);
    assert.doesNotMatch(result.stdout + result.stderr, /never-print-this/);
  }
  assert.ok(!fs.existsSync(path.join(root, 'CLAUDE.md')));
  assert.deepEqual(listBackups(root), []);
});

test('one protected target blocks the batch until forced, then managed updates work', t => {
  const { root, read, write } = fixture(t, { 'AGENTS.md': 'first' });
  const targets = ['gemini', 'claude'];
  for (const original of ['manual', '', '<!-- Managed by agent-doctor from OTHER.md. Do not edit directly. -->\n\nold']) {
    write('CLAUDE.md', original);
    assert.throws(() => syncInstructions(root, { targets }), /Protected targets: CLAUDE.md/);
    assert.equal(read('CLAUDE.md'), original);
    assert.throws(() => read('GEMINI.md'), { code: 'ENOENT' });
    assert.deepEqual(listBackups(root), []);
  }
  const { backup } = syncInstructions(root, { targets, force: true });
  assert.deepEqual(listBackups(root), [{ id: backup, status: 'active' }]);
  assert.match(read('CLAUDE.md'), /first$/);
  write('AGENTS.md', 'second');
  syncInstructions(root, { targets });
  assert.match(read('CLAUDE.md'), /second$/);
  assert.equal(read('GEMINI.md'), read('CLAUDE.md'));
});

test('diff previews edits and redacts credentials on either side without writing', t => {
  const { root, read, write } = fixture(t);
  const secret = 'prefix_ghp_' + 'Ab12'.repeat(8);
  for (const [before, after] of [['old', 'new'], [secret, 'new'], ['old', secret]]) {
    write('AGENTS.md', after);
    write('CLAUDE.md', before);
    const result = syncInstructions(root, { diff: true, targets: 'claude' });
    const diff = result.diffs['CLAUDE.md'];
    if (before === secret || after === secret) {
      assert.match(diff, /\[REDACTED\]/);
      assert.ok(!JSON.stringify(result).includes(secret));
    } else {
      assert.match(diff, /^-old$/m);
      assert.match(diff, /^\+new$/m);
    }
    assert.equal(read('CLAUDE.md'), before);
  }
});

test('large diffs replace the entire block including common interior lines', t => {
  const body = word => (word + '\n').repeat(501) + 'shared\n' + (word + '\n').repeat(501);
  const { root } = fixture(t, { 'AGENTS.md': body('new'), 'CLAUDE.md': body('old') });
  const { diffs } = syncInstructions(root, { diff: true, targets: 'claude' });
  assert.match(diffs['CLAUDE.md'], /^-shared$/m);
  assert.match(diffs['CLAUDE.md'], /^\+shared$/m);
});

test('force refuses a symlink target', t => {
  const { root, read } = fixture(t, { 'AGENTS.md': 'new', 'manual.md': 'keep' });
  try {
    fs.symlinkSync(path.join(root, 'manual.md'), path.join(root, 'CLAUDE.md'), 'file');
  } catch (err) {
    if (['EPERM', 'EACCES', 'ENOSYS', 'ENOTSUP'].includes(err.code)) return t.skip(err.code);
    throw err;
  }
  assert.throws(() => syncInstructions(root, { force: true }), /symlink/);
  assert.equal(read('manual.md'), 'keep');
});

test('section plan reports different-source protection and a blank source without writing', t => {
  const prior = 'Team notes.\r\n\r\n<!-- agent-doctor:shared:start -->\r\n'
    + '<!-- agent-doctor:shared:from docs/old.md -->\r\nold\r\n<!-- agent-doctor:shared:end -->\r\n';
  const { root, read } = fixture(t, { 'docs/new.md': ' \n', 'CLAUDE.md': prior, 'GEMINI.md': 'Team notes.\n' });
  const options = { from: './docs/new.md', targets: 'claude,gemini', mode: 'section', plan: true };
  const result = syncInstructions(root, options);
  assert.equal(result.from, 'docs/new.md');
  assert.deepEqual(result.plan, {
    mode: 'section', sourceState: 'blank',
    targets: [
      { target: 'claude', file: 'CLAUDE.md', status: 'protected', reason: 'other-source' },
      { target: 'gemini', file: 'GEMINI.md', status: 'update' },
    ],
  });
  assert.deepEqual(result.protectedFiles, ['CLAUDE.md']);
  assert.equal(read('CLAUDE.md'), prior);
  assert.equal(read('GEMINI.md'), 'Team notes.\n');
  assert.deepEqual(fs.readdirSync(process.env.AGENT_DOCTOR_HOME), []);
  assert.throws(() => syncInstructions(root, { ...options, diff: true }), /--plan.*--diff/);
  assert.throws(() => syncInstructions(root, { ...options, plan: false, force: true }), /empty source/);
});

test('sync loads source, targets and mode from custom config and respects overrides', t => {
  const { root, read } = fixture(t, {
    'rules.md': 'Custom', 'AGENTS.md': 'Default', 'CLAUDE.md': 'Local',
    'custom.json': { sync: { from: 'rules.md', targets: ['claude'], mode: 'section' } },
  });
  const config = 'custom.json';
  assert.deepEqual(syncInstructions(root, { config }).drift, ['CLAUDE.md']);
  assert.match(read('CLAUDE.md'), /Local[\s\S]*Custom/);
  const result = syncInstructions(root, { config, plan: true, from: 'AGENTS.md', targets: 'gemini', mode: 'full' });
  assert.equal(result.from, 'AGENTS.md');
  assert.deepEqual(result.drift, ['GEMINI.md']);
  assert.equal(result.plan.mode, 'full');
});

test('diff redacts embedded tokens and PEM headers', t => {
  const { root, write } = fixture(t);
  for (const value of ['prefix_hf_' + 'Ab12'.repeat(5), '-----BEGIN EC PRIVATE KEY-----']) {
    write('AGENTS.md', value);
    const { diffs } = syncInstructions(root, { diff: true, targets: 'claude' });
    assert.match(diffs['CLAUDE.md'], /\[REDACTED\]/);
    assert.ok(!diffs['CLAUDE.md'].includes(value));
  }
});
