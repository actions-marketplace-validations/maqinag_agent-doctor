import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { checkWorkspace, syncInstructions } from '../src/index.js';
import { fixture } from './helpers.js';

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
