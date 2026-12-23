import fs from 'node:fs';
import path from 'node:path';
import { configName, glob, isLocalSource, localPath, read, samePath, targets } from './discovery.js';
import { containsSecret, frontmatter, skillName } from './checks/content.js';
import { renderSection, sharedSection, validSectionSource } from './section.js';
import { managedBy, managedContent } from './sync.js';
import { saveChanges, writablePath } from './backup.js';

function unsafe(text) {
  return containsSecret(text, { embedded: true }) || /[\uFFFD\0]/.test(text);
}

function renameSkill(file, text) {
  const name = file.split('/').at(-2);
  const header = frontmatter.exec(text);
  if (!skillName.test(name) || !header || header.index !== 0) return text;
  const fields = header[1];
  const start = text.indexOf('\n') + 1;
  const end = start + fields.length;
  // Only edit unambiguous top-level mappings and single-line scalar names.
  const lines = fields.split(/\r?\n/);
  if (lines.some(line => /^[\w.-]+:[ \t]*[\[{]/.test(line) && !/[\]}]\s*(?:#.*)?$/.test(line))) return text;
  if (lines.some(line => !/^(?:\s*$|\s*#|[ \t]+|[\w.-]+:(?:\s|$))/.test(line))) return text;
  const names = lines.filter(line => line.startsWith('name:'));
  if (names.length > 1) return text;
  if (!names.length) {
    if (!lines.some(line => /^[\w.-]+:/.test(line))) return text;
    return text.slice(0, start) + 'name: ' + name + (text[start - 2] === '\r' ? '\r\n' : '\n') + text.slice(start);
  }
  const match = /^name:([ \t]*)(?:("[^"]*"|'[^']*'|[\p{L}\p{N}_.-]+(?:[ \t]+[\p{L}\p{N}_.-]+)*))?([ \t]*(?:#.*)?)$/u.exec(names[0]);
  const rest = lines.slice(lines.indexOf(names[0]) + 1);
  const next = rest.find(line => line.trim() && !/^\s*#/.test(line));
  if (!match || /^[ \t]+\S/.test(next ?? '')) return text;
  if (match[2]?.replace(/^(['"])(.*)\1$/, '$2') === name) return text;
  const quote = /^['"]/.exec(match[2] ?? '')?.[0] ?? '';
  const suffix = match[3].startsWith('#') ? ' ' + match[3] : match[3];
  const replacement = 'name:' + (match[1] || ' ') + quote + name + quote + suffix;
  return text.slice(0, start) + fields.replace(/^name:.*$/m, () => replacement) + text.slice(end);
}

export function applyFixes(files, config, findings, configPath = path.resolve(files.rootDir, configName)) {
  const { rootDir: root } = files;
  const { from, targets: selected } = config.sync;
  const sourcePath = path.resolve(root, from);
  const label = path.relative(root, sourcePath).split(path.sep).join('/');
  const fixed = [];
  const instructions = [];
  const pending = new Set();
  for (const { ruleId, file } of findings) {
    if (ruleId === 'AD007') {
      pending.add(file);
      continue;
    }
    if (ruleId !== 'AD005' && ruleId !== 'AD006') continue;
    const raw = fs.readFileSync(localPath(root, file), 'utf8');
    if (unsafe(raw)) continue;
    const before = raw.replace(/^\uFEFF/, '');
    let after;
    if (ruleId === 'AD005') {
      const destPath = path.resolve(root, file);
      if (isLocalSource(root, from) || samePath(sourcePath, configPath)
          || samePath(destPath, configPath) || samePath(sourcePath, destPath)) continue;
      const section = sharedSection(before);
      if (section) {
        if (section.invalid || section.from !== label) continue;
      } else if (config.sync.mode === 'section' || !managedBy(raw, label)) continue;
      if (!files.instructions.includes(from)
          || !selected.some(key => targets[key] === file)) continue;
      const source = read(root, from);
      if (!source.trim() || unsafe(source) || files.mcp.includes(label) || files.local.includes(label)) continue;
      if (section) {
        if (!validSectionSource(label, source)) continue;
        after = renderSection(before, section, label, source);
      } else {
        after = managedContent(label, source);
      }
    } else {
      after = renameSkill(file, before);
    }
    if (before === after) continue;
    const dest = writablePath(root, file);
    const bom = raw.startsWith('\uFEFF') ? '\uFEFF' : '';
    if (ruleId === 'AD005') {
      instructions.push({ file, before: Buffer.from(raw), after: Buffer.from(bom + after) });
    } else {
      fs.writeFileSync(dest, bom + after);
    }
    fixed.push({ ruleId, file });
  }

  saveChanges(root, instructions);

  if (pending.size && !config.ignorePaths.some(pattern => glob(pattern).test('.gitignore'))) {
    const dest = writablePath(root, '.gitignore');
    const before = fs.existsSync(dest) ? read(root, '.gitignore') : '';
    const lines = new Set(before.split(/\r?\n/).map(line => line.trimEnd()));
    const missing = [...pending].filter(file => !lines.has(file));
    if (missing.length && !unsafe(before)) {
      const eol = before.includes('\r\n') ? '\r\n' : '\n';
      const prefix = before && !before.endsWith('\n') ? eol : '';
      fs.appendFileSync(dest, prefix + missing.join(eol) + eol);
      for (const file of missing) fixed.push({ ruleId: 'AD007', file });
    }
  }
  return fixed;
}
