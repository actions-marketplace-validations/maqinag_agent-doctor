import test from 'node:test';
import assert from 'node:assert/strict';
import { checkWorkspace, listBackups, listWorkspace, syncInstructions } from '../src/index.js';
import { fixture } from './helpers.js';

const fix = root => checkWorkspace(root, { fix: true });

test('AD007 creates or appends only missing ignores and is idempotent', t => {
  const { root, write, read } = fixture(t, { '.env': 'TEST=1' });
  assert.deepEqual(fix(root).fixed, [{ ruleId: 'AD007', file: '.env' }]);
  assert.equal(read('.gitignore'), '.env\n');
  write('.gitignore', '# keep\r\n.env');
  write('.claude/settings.local.json', {});
  write('.codex/auth.json', {});
  assert.deepEqual(fix(root).findings, []);
  assert.deepEqual(fix(root).fixed, []);
  assert.equal(read('.gitignore'), '# keep\r\n.env\r\n.claude/settings.local.json\r\n.codex/auth.json\r\n');
});

test('AD005 refreshes only existing managed targets selected by config', t => {
  const { root, write, read } = fixture(t, {
    '.agent-doctor.json': { sync: { from: 'docs/source.md', targets: ['claude', 'cursor', 'copilot'] } },
    'docs/source.md': 'old', '.cursorrules': 'manual',
  });
  syncInstructions(root, { targets: ['claude', 'gemini'] });
  write('docs/source.md', 'new');
  assert.deepEqual(fix(root).fixed, [{ ruleId: 'AD005', file: 'CLAUDE.md' }]);
  assert.match(read('CLAUDE.md'), /\n\nnew$/);
  assert.match(read('GEMINI.md'), /\n\nold$/);
  assert.equal(read('.cursorrules'), 'manual');
  assert.throws(() => read('.github/copilot-instructions.md'), { code: 'ENOENT' });
});

test('AD005 excludes the custom config as a source and leaves managed targets alone', t => {
  const original = '<!-- Managed by agent-doctor from team.json. Do not edit directly. -->\n\nold';
  const { root, read } = fixture(t, {
    'team.json': { sync: { from: 'team.json', targets: ['claude'] } },
    'CLAUDE.md': original,
  });
  assert.deepEqual(listWorkspace(root, { config: 'team.json' }).instructions, ['CLAUDE.md']);
  assert.deepEqual(checkWorkspace(root, { config: 'team.json', fix: true }).fixed, []);
  assert.equal(read('CLAUDE.md'), original);
  assert.deepEqual(listBackups(root), []);
});

test('AD005 leaves a custom config at a target path unchanged', t => {
  const { root, read } = fixture(t, { 'AGENTS.md': 'source', 'CLAUDE.md': '{}' });
  assert.deepEqual(checkWorkspace(root, { config: 'CLAUDE.md', fix: true }).fixed, []);
  assert.equal(read('CLAUDE.md'), '{}');
  assert.deepEqual(listBackups(root), []);
});

test('AD006 preserves comments, BOM, line endings, description and body', t => {
  const skill = '.agents/skills/run-tests/SKILL.md';
  const before = '\uFEFF---\r\nname: "old" # keep\r\ndescription: |\r\n  Tests\r\n---\r\nname: old';
  const { root, write, read } = fixture(t, { [skill]: before });
  assert.deepEqual(fix(root).findings, []);
  assert.equal(read(skill), before.replace('"old"', '"run-tests"'));
  write(skill, '---\nextra: true\n---\nBody');
  assert.equal(fix(root).summary.errors, 1);
  assert.equal(read(skill), '---\nname: run-tests\nextra: true\n---\nBody');
  assert.deepEqual(fix(root).fixed, []);
});

test('AD006 skips invalid directories, malformed or ambiguous names', t => {
  const files = {
    '.agents/skills/Bad/SKILL.md': '---\nname: old\n---',
    '.agents/skills/no-header/SKILL.md': 'name: old',
    '.agents/skills/duplicate/SKILL.md': '---\nname: old\nname: other\n---',
    '.agents/skills/block/SKILL.md': '---\nname: |\n  old\n---',
  };
  const { root, read } = fixture(t, files);
  assert.deepEqual(fix(root).fixed, []);
  for (const [file, content] of Object.entries(files)) assert.equal(read(file), content);
});

test('AD001 and AD004 stay manual, including source and skill secrets', t => {
  const secret = 'ghp_' + 'a'.repeat(30);
  const files = {
    'AGENTS.md': secret,
    'CLAUDE.md': '<!-- Managed by agent-doctor from AGENTS.md. Do not edit directly. -->\n\nold',
    '.mcp.json': '{',
    '.agents/skills/test/SKILL.md': '---\nname: wrong\ndescription: Test\n---\n' + secret,
  };
  const { root, read } = fixture(t, files);
  const report = fix(root);
  assert.deepEqual(report.fixed, []);
  assert.equal(report.summary.errors, 3);
  for (const [file, content] of Object.entries(files)) assert.equal(read(file), content);
});

test('fix protects embedded token-like text even without a word boundary', t => {
  const { root, read, write } = fixture(t, { 'AGENTS.md': 'word' });
  syncInstructions(root, { targets: ['claude'] });
  const content = read('CLAUDE.md') + 'ghp_' + 'a'.repeat(30);
  write('CLAUDE.md', content);
  assert.deepEqual(fix(root).fixed, []);
  assert.equal(read('CLAUDE.md'), content);
});

test('AD005 never copies sensitive sources, including ignored paths and aliases', t => {
  const { root, read, write } = fixture(t, { 'AGENTS.md': 'reference' });
  for (const from of ['.env', './.env', '.ENV', '.env.local', '.codex/auth.json', '.claude/settings.local.json']) {
    const original = '<!-- Managed by agent-doctor from ' + from.replace(/^\.\//, '') + '. Do not edit directly. -->\n\nold';
    write(from, 'PRIVATE=never-print-this');
    write('CLAUDE.md', original);
    for (const ignorePaths of [[], ['.env', '.codex/auth.json']]) {
      write('.agent-doctor.json', { sync: { from, targets: ['claude'] }, ignorePaths });
      const report = checkWorkspace(root, { fix: true, force: true });
      assert.ok(report.findings.some(f => f.ruleId === 'AD005' && f.file === 'CLAUDE.md'));
      assert.ok(!report.fixed.some(f => f.ruleId === 'AD005'));
      assert.ok(!JSON.stringify(report).includes('never-print-this'));
      assert.equal(read('CLAUDE.md'), original);
    }
  }
  assert.deepEqual(listBackups(root), []);
});
