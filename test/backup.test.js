import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { checkWorkspace, listBackups, rollbackLatest, syncInstructions } from '../src/index.js';
import { bin, fixture } from './helpers.js';

const sync = root => syncInstructions(root, { targets: 'claude' });

test('rollback removes a newly created file and consumes its backup', t => {
  const { root, read } = fixture(t, { 'AGENTS.md': 'new' });
  const { backup } = sync(root);
  assert.match(read('CLAUDE.md'), /new$/);
  assert.equal(rollbackLatest(root), backup);
  assert.throws(() => read('CLAUDE.md'), { code: 'ENOENT' });
  assert.deepEqual(listBackups(root), [{ id: backup, status: 'restored' }]);
  assert.throws(() => rollbackLatest(root), /No available backup/);
});

test('forced overwrite restores exact original bytes including BOM and CRLF', t => {
  const original = '\uFEFFfirst\r\nsecond\r\n';
  const { root, read } = fixture(t, { 'AGENTS.md': 'new', 'CLAUDE.md': original });
  syncInstructions(root, { targets: 'claude', force: true });
  assert.match(read('CLAUDE.md'), /new$/);
  rollbackLatest(root);
  assert.deepEqual(fs.readFileSync(path.join(root, 'CLAUDE.md')), Buffer.from(original));
});

test('successive rollbacks restore changes in reverse order', t => {
  const { root, read, write } = fixture(t, { 'AGENTS.md': 'one' });
  const first = sync(root);
  const previous = read('CLAUDE.md');
  write('AGENTS.md', 'two');
  const second = sync(root);
  assert.match(read('CLAUDE.md'), /two$/);
  assert.equal(rollbackLatest(root), second.backup);
  assert.equal(read('CLAUDE.md'), previous);
  assert.equal(rollbackLatest(root), first.backup);
  assert.throws(() => read('CLAUDE.md'), { code: 'ENOENT' });
});

test('one manual edit blocks the entire rollback and retains the backup', t => {
  const { root, read, write } = fixture(t, { 'AGENTS.md': 'new' });
  const { backup } = syncInstructions(root, { targets: 'claude,gemini' });
  const before = read('CLAUDE.md');
  write('GEMINI.md', 'manual');
  assert.throws(() => rollbackLatest(root), /changed after sync/);
  assert.equal(read('CLAUDE.md'), before);
  assert.equal(read('GEMINI.md'), 'manual');
  assert.deepEqual(listBackups(root), [{ id: backup, status: 'active' }]);
});

test('tampering with backup bytes or the written digest prevents restore', t => {
  const { root, read } = fixture(t, { 'AGENTS.md': 'new', 'CLAUDE.md': 'old' });
  const { backup } = syncInstructions(root, { targets: 'claude', force: true });
  const before = read('CLAUDE.md');
  const store = path.join(process.env.AGENT_DOCTOR_HOME, '.agent-doctor', 'backups');
  const file = path.join(store, fs.readdirSync(store)[0], backup + '.active.json');
  const json = fs.readFileSync(file, 'utf8');
  for (const field of ['original', 'written']) {
    const data = JSON.parse(json);
    data.entries[0][field] = field === 'original' ? Buffer.from('changed').toString('base64') : '0'.repeat(64);
    fs.writeFileSync(file, JSON.stringify(data));
    assert.throws(() => rollbackLatest(root), /integrity check failed/);
    assert.equal(read('CLAUDE.md'), before);
  }
});

test('workspaces sharing a backup home have independent histories', t => {
  const { root, write, read } = fixture(t, { 'AGENTS.md': 'one' });
  write('other/AGENTS.md', 'two');
  const other = path.join(root, 'other');
  const first = sync(root);
  assert.deepEqual(listBackups(other), []);
  assert.throws(() => rollbackLatest(other), /No available backup/);
  const second = sync(other);
  assert.deepEqual(listBackups(root), [{ id: first.backup, status: 'active' }]);
  assert.equal(rollbackLatest(root), first.backup);
  assert.match(read('other/CLAUDE.md'), /two$/);
  assert.equal(rollbackLatest(other), second.backup);
});

test('previews and unchanged syncs do not create backups', t => {
  const { root } = fixture(t, { 'AGENTS.md': 'new' });
  for (const mode of [{ dryRun: true }, { check: true }, { diff: true }]) {
    assert.deepEqual(syncInstructions(root, { targets: 'claude', ...mode }).drift, ['CLAUDE.md']);
    assert.deepEqual(listBackups(root), []);
  }
  const { backup } = sync(root);
  assert.deepEqual(sync(root).drift, []);
  assert.deepEqual(listBackups(root), [{ id: backup, status: 'active' }]);
});

test('AD005 fixes can be rolled back independently of the initial sync', t => {
  const { root, read, write } = fixture(t, { 'AGENTS.md': 'one' });
  sync(root);
  const before = read('CLAUDE.md');
  write('AGENTS.md', 'two');
  assert.deepEqual(checkWorkspace(root, { fix: true }).fixed, [{ ruleId: 'AD005', file: 'CLAUDE.md' }]);
  assert.match(read('CLAUDE.md'), /two$/);
  assert.equal(listBackups(root).length, 2);
  rollbackLatest(root);
  assert.equal(read('CLAUDE.md'), before);
});

test('CLI backup list and rollback --latest track the same record', t => {
  const { root, read } = fixture(t, { 'AGENTS.md': 'new' });
  const cli = (...args) => execFileSync(process.execPath, [bin, ...args], { encoding: 'utf8' });
  const { backup } = sync(root);
  assert.ok(cli('backup', 'list', root).includes('active ' + backup));
  assert.equal(cli('rollback', root, '--latest').trim(), 'Restored: ' + backup);
  assert.throws(() => read('CLAUDE.md'), { code: 'ENOENT' });
  assert.ok(cli('backup', 'list', root).includes('restored ' + backup));
});
