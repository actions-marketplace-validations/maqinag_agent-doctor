import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { fixture } from './helpers.js';

test('composite metadata declares branding, setup, inputs and outputs', () => {
  const yaml = fs.readFileSync(new URL('../action.yml', import.meta.url), 'utf8');
  assert.match(yaml, /using: composite/);
  assert.match(yaml, /icon: 'shield', color: 'blue'/);
  assert.match(yaml, /uses: actions\/setup-node@/);
  assert.match(yaml, /shell: bash/);
  for (const key of ['path', 'strict', 'format', 'sarif-file', 'sync-check', 'node-version']) {
    assert.ok(yaml.includes('inputs.' + key));
  }
  for (const key of ['errors', 'warnings', 'sarif-file']) assert.ok(yaml.includes('steps.audit.outputs.' + key));
});

test('action emits counts and repository-relative SARIF on strict failure and checks sync', t => {
  const { root, read, write } = fixture(t, { 'my app/.env': '', 'my app/AGENTS.md': 'test' });
  const run = (strict, sync) => spawnSync(process.execPath, [fileURLToPath(new URL('../src/action.js', import.meta.url))], {
    cwd: root, encoding: 'utf8', env: {
      ...process.env, AUDIT_PATH: 'my app', AUDIT_FORMAT: 'json', AUDIT_STRICT: strict,
      AUDIT_SYNC: sync, AUDIT_SARIF: 'reports/test.sarif', GITHUB_OUTPUT: 'outputs',
    },
  });
  const result = run('true', 'false');
  assert.equal(result.status, 1, result.stderr);
  assert.equal(JSON.parse(result.stdout).summary.warnings, 1);
  assert.equal(read('outputs'), 'errors=0\nwarnings=1\nsarif-file=reports/test.sarif\n');
  const sarif = JSON.parse(read('reports/test.sarif'));
  assert.equal(sarif.version, '2.1.0');
  assert.equal(sarif.runs[0].results[0].locations[0].physicalLocation.artifactLocation.uri, 'my%20app/.env');
  assert.equal(run('false', 'false').status, 0);
  write('my app/.gitignore', '.env');
  assert.equal(run('false', 'true').status, 1);
  assert.throws(() => read('my app/CLAUDE.md'), { code: 'ENOENT' });
});
