import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const bin = fileURLToPath(new URL('../bin/agent-doctor.mjs', import.meta.url));

export function cli(status, ...args) {
  const result = spawnSync(process.execPath, [bin, ...args], { encoding: 'utf8' });
  assert.ifError(result.error);
  assert.equal(result.status, status, result.stderr + result.stdout);
  return result.stdout;
}

export function fixture(t, files = {}) {
  const testDir = path.join(path.dirname(bin), '..', 'test');
  const root = fs.mkdtempSync(path.join(testDir, 'fixture-'));
  const prevHome = process.env.AGENT_DOCTOR_HOME;
  const home = fs.mkdtempSync(path.join(testDir, 'home-'));
  process.env.AGENT_DOCTOR_HOME = home;
  t.after(() => {
    if (prevHome === undefined) delete process.env.AGENT_DOCTOR_HOME;
    else process.env.AGENT_DOCTOR_HOME = prevHome;
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  });
  function write(file, content) {
    const dest = path.join(root, file);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, typeof content === 'string' ? content : JSON.stringify(content));
  }
  for (const [file, content] of Object.entries(files)) write(file, content);
  return { root, write, read: file => fs.readFileSync(path.join(root, file), 'utf8') };
}
