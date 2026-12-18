import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { initCiWorkflow, version } from '../src/index.js';
import { fixture } from './helpers.js';

test('initCiWorkflow protects existing files and enables inputs independently', t => {
  const { root, read } = fixture(t);
  const file = '.github/workflows/agent-doctor.yml';
  assert.equal(initCiWorkflow(root), path.join(root, file));
  const original = read(file);
  assert.ok(original.includes(`uses: maqinag/agent-doctor@v${version}\n`));
  assert.doesNotMatch(original, /with:|sarif|security-events/);
  assert.throws(() => initCiWorkflow(root, { strict: true }), /--force/);
  assert.equal(read(file), original);
  for (const [option, input] of [['strict', "strict: 'true'"], ['syncCheck', "sync-check: 'true'"],
    ['nested', "nested: 'true'"], ['sarif', 'sarif-file: agent-doctor.sarif']]) {
    initCiWorkflow(root, { force: true, [option]: true });
    const yaml = read(file);
    assert.equal(yaml.includes('github/codeql-action/upload-sarif@v3'), option === 'sarif');
    assert.ok(yaml.includes('        with:\n          ' + input + '\n'));
    assert.equal(yaml.includes('security-events: write'), option === 'sarif');
  }
});
