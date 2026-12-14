import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const bin = fileURLToPath(new URL('../bin/agent-doctor.mjs', import.meta.url));

export function fixture(t, files = {}) {
  const root = fs.mkdtempSync(path.join(path.dirname(bin), '..', 'test', 'fixture-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  function write(file, content) {
    const dest = path.join(root, file);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, typeof content === 'string' ? content : JSON.stringify(content));
  }
  for (const [file, content] of Object.entries(files)) write(file, content);
  return { root, write, read: file => fs.readFileSync(path.join(root, file), 'utf8') };
}
