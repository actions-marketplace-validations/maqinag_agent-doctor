import test from 'node:test';
import assert from 'node:assert/strict';
import { checkWorkspace, listBackups, rollbackLatest, syncInstructions } from '../src/index.js';
import { cli, fixture } from './helpers.js';

const start = '<!-- agent-doctor:shared:start -->';
const end = '<!-- agent-doctor:shared:end -->';
const options = { mode: 'section', targets: 'claude' };

test('section sync and check --fix preserve local text, BOM and line endings', t => {
  const local = '\uFEFFLocal notes\r\n';
  const block = body => local + '\r\n' + start + '\r\n' + body + '\r\n' + end + '\r\n';
  const { root, read, write } = fixture(t, { 'AGENTS.md': 'first', 'CLAUDE.md': local });
  cli(0, 'sync', root, '--mode', 'section', '--targets', 'claude');
  assert.equal(read('CLAUDE.md'), block('first'));
  const footer = '\r\nKeep this too.';
  write('CLAUDE.md', block('first') + footer);
  write('AGENTS.md', 'second\nline\n');
  syncInstructions(root, options);
  const before = block('second\r\nline') + footer;
  assert.equal(read('CLAUDE.md'), before);
  assert.deepEqual(syncInstructions(root, options).drift, []);
  write('AGENTS.md', 'third');
  const report = JSON.parse(cli(0, 'check', root, '--fix', '--format=json'));
  assert.deepEqual(report.fixed, [{ ruleId: 'AD005', file: 'CLAUDE.md' }]);
  assert.deepEqual(report.findings, []);
  assert.equal(read('CLAUDE.md'), block('third') + footer);
  rollbackLatest(root);
  assert.equal(read('CLAUDE.md'), before);
});

test('section sync rejects unsafe sources and check --fix leaves existing blocks alone', t => {
  const prior = [start, 'old', end].join('\n');
  const { root, write, read } = fixture(t, { 'CLAUDE.md': prior });
  for (const source of [start, end, '~~~js\ncode', '````\n```']) {
    write('AGENTS.md', source);
    assert.throws(() => syncInstructions(root, options), /Reserved marker or unclosed Markdown fence/);
    assert.deepEqual(checkWorkspace(root, { fix: true }).fixed, []);
    assert.equal(read('CLAUDE.md'), prior);
  }
  assert.deepEqual(listBackups(root), []);
});

test('malformed or fenced targets block the whole batch even with force', t => {
  const { root, write, read } = fixture(t, { 'AGENTS.md': 'new' });
  const block = [start, 'old', end].join('\n');
  for (const target of ['~~~md', start, end, block + '\n' + block, '```\n' + block + '\n```', start + '\n~~~\n' + end]) {
    write('CLAUDE.md', target);
    assert.throws(() => syncInstructions(root, { ...options, targets: 'gemini,claude', force: true }),
      /invalid shared markers|Unclosed Markdown fence/);
    assert.deepEqual(checkWorkspace(root, { fix: true }).fixed, []);
    assert.equal(read('CLAUDE.md'), target);
    assert.throws(() => read('GEMINI.md'), { code: 'ENOENT' });
  }
  assert.deepEqual(listBackups(root), []);
});

test('switching section sources requires force and check --fix skips mismatched origins', t => {
  const { root, read } = fixture(t, { 'AGENTS.md': 'default', 'docs/team.md': 'custom', 'CLAUDE.md': 'Local' });
  syncInstructions(root, { ...options, from: 'docs/team.md' });
  const prior = read('CLAUDE.md');
  assert.match(prior, /<!-- agent-doctor:shared:from docs\/team\.md -->\ncustom/);
  assert.deepEqual(checkWorkspace(root, { fix: true }).fixed, []);
  assert.throws(() => syncInstructions(root, options), /Protected targets/);
  assert.equal(read('CLAUDE.md'), prior);
  syncInstructions(root, { ...options, force: true });
  assert.equal(read('CLAUDE.md'), ['Local', '', start, 'default', end, ''].join('\n'));
});
