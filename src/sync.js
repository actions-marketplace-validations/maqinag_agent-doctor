import { renderSection, sharedSection } from './section.js';
import { managedHeader } from './checks/content.js';
import { previewDiff } from './diff.js';
import fs from 'node:fs';
import path from 'node:path';
import { configName, defaults, isLocalSource, loadConfig, localPath, read, samePath, targets, workspace } from './discovery.js';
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
  if (options.plan && options.diff) throw new Error('Use --plan or --diff, not both.');
  const root = workspace(dir);
  const config = loadConfig(root, options.config).sync;
  const from = options.from ?? config.from;
  const selected = options.targets ?? config.targets;
  const names = typeof selected === 'string' ? selected.split(',').map(x => x.trim()) : selected;
  if (!Array.isArray(names) || !names.length
      || Array.from(names).some(name => typeof name !== 'string' || !Object.hasOwn(targets, name))) {
    throw new Error('Choose targets from ' + Object.keys(targets).join(', ') + '.');
  }
  if (isLocalSource(root, from)) throw new Error('Refusing to sync from a sensitive local file.');
  const source = localPath(root, from);
  const configPath = path.resolve(root, options.config ?? configName);
  if (samePath(configPath, source)) throw new Error('Configuration file cannot be the sync source.');
  const label = path.relative(root, source).split(path.sep).join('/');
  const mode = options.mode ?? config.mode ?? 'full';
  if (!['full', 'section'].includes(mode)) throw new Error('Invalid sync mode. Choose full or section.');
  const unique = new Set(names);
  for (const name of unique) {
    const dest = writablePath(root, targets[name]);
    if (samePath(configPath, dest)) throw new Error('Configuration file cannot be a sync target.');
    if (samePath(source, dest)) throw new Error('Source cannot also be a target.');
  }
  const body = read(root, from);
  const preview = options.check || options.dryRun || options.diff || options.plan;
  const blank = !body.trim();
  if (!preview && blank) throw new Error('Refusing to sync an empty source. Add instructions first.');
  if (/[\uFFFD\0]/.test(body)) throw new Error('Refusing to sync non-text content. Check the source encoding.');
  const full = managedContent(label, body);
  const changes = [];
  const protectedFiles = [];
  const drift = [];
  const diffs = {};
  const plan = options.plan ? { mode, sourceState: blank ? 'blank' : 'ready', targets: [] } : null;
  for (const name of unique) {
    const file = targets[name];
    const bytes = snapshot(root, file);
    const before = bytes?.toString('utf8') ?? '';
    const plain = before.replace(/^\uFEFF/, '');
    const section = sharedSection(plain);
    const bom = before.startsWith('\uFEFF') ? '\uFEFF' : '';
    let content = bom + full;
    let reason;
    if (mode === 'section') {
      if (section?.invalid || /[\uFFFD\0]/.test(before)) {
        throw new Error(file + ': invalid shared markers or non-text content.');
      }
      const whole = managedHeader.test(plain);
      if (whole && plain.replace(/\r\n/g, '\n') !== full.replace(/\r\n/g, '\n')) {
        throw new Error(file + ': review the existing full-file header before migrating to section mode.');
      }
      content = bom + renderSection(whole ? '' : plain, section, label, body);
      if (section && section.from !== label) reason = 'other-source';
    } else if (bytes !== null) {
      if (section) reason = 'shared-section';
      else if (!managedBy(before, label)) reason = managedHeader.test(plain) ? 'other-source' : 'unmanaged';
    }
    if (reason) protectedFiles.push(file);
    const changed = before !== content;
    if (plan) {
      const status = reason ? 'protected' : !changed ? 'unchanged' : bytes === null ? 'create' : 'update';
      plan.targets.push({ target: name, file, status, ...(reason && { reason }) });
    }
    if (!changed) continue;
    drift.push(file);
    if (!preview) changes.push({ file, before: bytes, after: Buffer.from(content) });
    if (options.diff) diffs[file] = previewDiff(before, content);
  }
  const result = { from: label, drift, ...(options.diff && { diffs }) };
  if (protectedFiles.length) result.protectedFiles = protectedFiles;
  if (plan) result.plan = plan;
  if (preview || !changes.length) return result;
  if (protectedFiles.length && options.force !== true) {
    throw new Error('Protected targets: ' + protectedFiles.join(', ') + '. Review --diff before using --force.');
  }
  result.backup = saveChanges(root, changes);
  return result;
}
