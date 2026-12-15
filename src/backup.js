import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { localPath, targets, workspace } from './discovery.js';

const hash = data => createHash('sha256').update(data).digest('hex');
const digest = data => data === null ? null : hash(data);
const allowed = new Set(Object.values(targets));

export function writablePath(root, file) {
  const dest = localPath(root, file);
  const stat = fs.statSync(dest, { throwIfNoEntry: false });
  if (stat && (!stat.isFile() || stat.nlink > 1)) {
    throw new Error('Refusing to overwrite a hard link or non-regular file.');
  }
  return dest;
}

export function snapshot(root, file) {
  const dest = writablePath(root, file);
  return fs.existsSync(dest) ? fs.readFileSync(dest) : null;
}

function store(root) {
  const home = fs.realpathSync(process.env.AGENT_DOCTOR_HOME || os.homedir());
  const directory = localPath(home, '.agent-doctor/backups/' + hash(root));
  const relative = path.relative(root, directory);
  if (!path.isAbsolute(relative) && !/^\.\.(?:[\\/]|$)/.test(relative)) {
    throw new Error('Backup storage must be outside the workspace.');
  }
  return directory;
}

function history(directory) {
  if (!fs.existsSync(directory)) return [];
  return fs.readdirSync(directory).sort().reverse().flatMap(name => {
    const match = /^(\d{13}-[a-f0-9]{64})\.(pending|active|restored|reverted)\.json$/.exec(name);
    return match ? [{ id: match[1], status: match[2] }] : [];
  });
}

export function listBackups(dir) {
  return history(store(fs.realpathSync(workspace(dir))));
}

function verify(root, file, expected) {
  if (digest(snapshot(root, file)) !== expected) {
    throw new Error(file + ' changed since the snapshot. Refusing to overwrite it.');
  }
}

// Stage complete bytes alongside the destination so a short write cannot truncate it.
function replace(root, file, expected, data) {
  const dest = writablePath(root, file);
  if (data === null) {
    verify(root, file, expected);
    fs.unlinkSync(dest);
    return;
  }
  const tmp = dest + '.' + randomUUID() + '.tmp';
  const mode = fs.statSync(dest, { throwIfNoEntry: false })?.mode ?? 0o600;
  const fd = fs.openSync(tmp, 'wx', mode);
  try {
    try {
      fs.writeFileSync(fd, data);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    verify(root, file, expected);
    fs.renameSync(tmp, dest);
  } finally {
    if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
  }
}

// The same transaction also protects a manual restore that fails halfway.
function apply(root, changes, finish, onRevert) {
  const completed = [];
  const created = new Set();
  try {
    for (const change of changes) {
      const { file, before, after } = change;
      const parent = path.dirname(writablePath(root, file));
      if (!fs.existsSync(parent)) {
        fs.mkdirSync(parent);
        created.add(parent);
      }
      replace(root, file, digest(before), after);
      completed.push(change);
    }
    finish();
  } catch (error) {
    const failed = [];
    for (const { file, before, after } of completed.reverse()) {
      try {
        replace(root, file, digest(after), before);
      } catch {
        failed.push(file);
      }
    }
    for (const folder of created) {
      try { fs.rmdirSync(folder); } catch { /* Preserve non-empty directories. */ }
    }
    if (failed.length) {
      throw new Error('Rollback incomplete for ' + failed.join(', ') + '. Backup retained. ' + error.message);
    }
    onRevert?.();
    throw new Error('Changes rolled back. ' + error.message);
  }
}

export function saveChanges(dir, changes) {
  if (!changes.length) return;
  const root = fs.realpathSync(dir);
  const directory = store(root);
  const latest = history(directory)[0];
  const time = Math.max(Date.now(), latest ? Number(latest.id.slice(0, 13)) + 1 : 0);
  const entries = changes.map(({ file, before, after }) => {
    if (!allowed.has(file)) throw new Error('Unknown sync target.');
    verify(root, file, digest(before));
    return { file, original: before === null ? null : before.toString('base64'), written: hash(after) };
  });
  const json = JSON.stringify({ root, entries });
  const id = time + '-' + hash(json);
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const pending = path.join(directory, id + '.pending.json');
  replace(directory, path.basename(pending), null, Buffer.from(json));
  const mark = status => fs.renameSync(pending, path.join(directory, id + '.' + status + '.json'));
  apply(root, changes, () => mark('active'), () => mark('reverted'));
  return id;
}

export function rollbackLatest(dir) {
  const root = fs.realpathSync(workspace(dir));
  const directory = store(root);
  const record = history(directory).find(item => ['active', 'pending'].includes(item.status));
  if (!record) throw new Error('No available backup for this workspace.');
  const { id, status } = record;
  const source = writablePath(directory, id + '.' + status + '.json');
  const json = fs.readFileSync(source, 'utf8');
  if (hash(json) !== id.slice(14)) throw new Error('Backup integrity check failed.');
  const data = JSON.parse(json);
  if (data.root !== root || !Array.isArray(data.entries)) throw new Error('Invalid backup.');
  const changes = [];
  for (const { file, original, written } of data.entries) {
    if (!allowed.has(file)) throw new Error('Unknown backup target.');
    const before = snapshot(root, file);
    const after = original === null ? null : Buffer.from(original, 'base64');
    if (digest(before) === digest(after)) continue;
    if (digest(before) !== written) throw new Error(file + ' changed after sync. Refusing to restore.');
    changes.push({ file, before, after });
  }
  apply(root, changes, () => fs.renameSync(source, path.join(directory, id + '.restored.json')));
  return id;
}
