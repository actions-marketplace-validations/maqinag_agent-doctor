import { previewDiff } from './diff.js';
import fs from 'node:fs';
import path from 'node:path';
import { configName, defaults, loadConfig, localPath, read, targets, workspace } from './discovery.js';
import { saveChanges, snapshot, writablePath } from './backup.js';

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

export function managedBy(text, label) {
  return text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').startsWith(managedContent(label, ''));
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
  const changes = [];
  const protectedFiles = [];
  const drift = [];
  const diffs = {};
  for (const name of new Set(names)) {
    const file = targets[name];
    const dest = writablePath(root, file);
    if (path.relative(source, dest) === '') throw new Error('Source cannot also be a target.');
    const bytes = snapshot(root, file);
    const before = bytes?.toString('utf8') ?? '';
    if (before === content) continue;
    if (bytes !== null && !managedBy(before, label)) protectedFiles.push(file);
    changes.push({ file, before: bytes, after: Buffer.from(content) });
    drift.push(file);
    if (options.diff) diffs[file] = previewDiff(before, content);
  }
  const result = { from: label, drift, ...(options.diff && { diffs }) };
  if (protectedFiles.length) result.protectedFiles = protectedFiles;
  if (options.check || options.dryRun || options.diff || !changes.length) return result;
  if (protectedFiles.length && options.force !== true) {
    throw new Error('Protected targets: ' + protectedFiles.join(', ') + '. Review --diff before using --force.');
  }
  result.backup = saveChanges(root, changes);
  return result;
}
