import fs from 'node:fs';
import path from 'node:path';
import { configName, defaults, loadConfig, localPath, read, targets, workspace } from './discovery.js';

export function writablePath(root, file) {
  const dest = localPath(root, file);
  const stat = fs.statSync(dest, { throwIfNoEntry: false });
  if (stat && (!stat.isFile() || stat.nlink > 1)) {
    throw new Error('Refusing to overwrite a hard link or non-regular file.');
  }
  return dest;
}

export function initWorkspace(dir, { force = false } = {}) {
  const root = path.resolve(dir ?? '.');
  fs.mkdirSync(root, { recursive: true });
  const file = writablePath(root, configName);
  if (!force && fs.existsSync(file)) throw new Error('Configuration exists. Use --force to replace it.');
  fs.writeFileSync(file, JSON.stringify(defaults, null, 2) + '\n', { flag: force ? 'w' : 'wx' });
  return file;
}

export function managedContent(label, body) {
  if (/[\r\n]|-->/.test(label)) throw new Error('Invalid source file name.');
  return `<!-- Managed by agent-doctor from ${label}. Do not edit directly. -->\n\n` + body;
}

export function syncInstructions(dir, options = {}) {
  const root = workspace(dir);
  const config = loadConfig(root).sync;
  const from = options.from ?? config.from;
  const selected = options.targets ?? config.targets;
  const names = typeof selected === 'string' ? selected.split(',').map(x => x.trim()) : selected;
  if (!names.length || names.some(name => !Object.hasOwn(targets, name))) {
    throw new Error('Choose targets from ' + Object.keys(targets).join(', ') + '.');
  }
  const source = localPath(root, from);
  const label = path.relative(root, source).split(path.sep).join('/');
  const content = managedContent(label, read(root, from));
  const drift = [];
  for (const name of new Set(names)) {
    const file = targets[name];
    const dest = writablePath(root, file);
    if (path.relative(source, dest) === '') throw new Error('Source cannot also be a target.');
    if (!fs.existsSync(dest) || fs.readFileSync(dest, 'utf8') !== content) drift.push(file);
  }
  if (!options.check && !options.dryRun) {
    for (const file of drift) {
      const dest = writablePath(root, file);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, content);
    }
  }
  return { from: label, drift };
}
