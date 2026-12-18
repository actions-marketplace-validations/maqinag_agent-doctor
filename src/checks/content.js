import { sharedSection } from '../section.js';
import { glob, read, sensitive } from '../discovery.js';

const credential = /(?:sk-(?:ant-)?[A-Za-z0-9_-]{20,}|(?:gh[pousr]_|npm_|hf_)[A-Za-z0-9]{20,}|glpat-[A-Za-z0-9_-]{20,}|github_pat_[A-Za-z0-9_]{20,}|AIza[\w-]{35}|xox[baprs]-[\w-]{10,}|AKIA[A-Z0-9]{16}|[Bb]earer[ \t]+[\w.+/=-]{16,})/;
const privateKey = /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/;
const token = new RegExp('\\b' + credential.source + '|' + privateKey.source, 'g');
const placeholder = /^(?:sk-(?:ant-)?|gh[pousr]_|glpat-|npm_|hf_|github_pat_|AIza|xox[baprs]-|AKIA|Bearer\s+)(?:x+|YOUR_[\w-]+|REPLACE_ME[\w-]*|<[^>]+>)$/i;

// A destructive rewrite warrants a more conservative match than a diagnostic.
const embeddedToken = new RegExp(credential.source + '|' + privateKey.source, 'g');

export function containsSecret(text, { embedded = false } = {}) {
  return text.match(embedded ? embeddedToken : token)?.some(value => !placeholder.test(value)) ?? false;
}

export function scanSecrets(file, text, add, data) {
  const seen = data === undefined ? null : new Set();
  function report(line) {
    add('AD004', 'error', file, 'Possible hardcoded credential [REDACTED].', line,
      'Rotate the credential and reference an environment variable.');
  }
  text.split(/\r?\n/).forEach((line, i) => {
    if (!containsSecret(line)) return;
    if (seen) for (const match of line.match(token)) seen.add(match);
    report(i + 1);
  });

  // Parsing can reveal escaped credentials without a reliable source line.
  if (!seen) return;
  const pending = [data];
  while (pending.length) {
    const value = pending.pop();
    if (typeof value === 'string') {
      if (value.match(token)?.some(match => !seen.has(match) && !placeholder.test(match))) return report();
    } else if (value && typeof value === 'object') {
      for (const [key, child] of Object.entries(value)) pending.push(key, child);
    }
  }
}

export const frontmatter = /^---[ \t]*\r?\n([\s\S]*?)^---[ \t]*\r?$/m;
export const skillName = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const managedHeader = /^<!-- Managed by agent-doctor from .+?\. Do not edit directly\. -->\r?\n\r?\n/;

export function checkSkill(file, text, add) {
  const header = frontmatter.exec(text);
  if (!header || header.index !== 0) {
    return add('AD006', 'error', file, 'Missing YAML frontmatter.', 1);
  }
  const field = key => {
    const match = new RegExp(`^${key}:[ \\t]*(.*)$`, 'm').exec(header[1]);
    if (!match) return '';
    let value = match[1].trim().replace(/(?:^|\s+)#.*$/, '');
    if (/^[>|][+-]?$/.test(value)) {
      value = /^\r?\n[ \t]+(.+)/.exec(header[1].slice(match.index + match[0].length))?.[1] ?? '';
    }
    return value.replace(/^(['"])(.*)\1$/, '$2').trim();
  };
  const name = field('name');
  if (!name || !field('description')) {
    add('AD006', 'error', file, 'Frontmatter requires a name and description.', 1);
  }
  if (name && (!skillName.test(name) || name !== file.split('/').at(-2))) {
    add('AD006', 'warn', file, 'Use a kebab-case name matching the skill directory.', 1);
  }
}

export function checkInstructions(files, add, from = 'AGENTS.md') {
  if (!files.length) return;
  const normalize = text => text.replace(/\r\n/g, '\n')
    .replace(managedHeader, '').trim();
  const scoped = file => file !== from && file.endsWith('/AGENTS.md');
  const root = files.find(item => !scoped(item.file));
  const reference = root && normalize(root.text);
  const label = from.replace(/^\.\//, '').replaceAll('\\', '/');
  for (const { file, text } of files) {
    const section = !scoped(file) && file !== from && sharedSection(text);
    if (section && (section.invalid || section.from !== label)) {
      add('AD005', 'warn', file, 'Invalid shared section or mismatched source.', 1, 'Review the shared markers.');
      continue;
    }
    const body = normalize(section ? section.body : text);
    if (!body || (!scoped(file) && body !== reference)) {
      add('AD005', 'warn', file, body ? 'Instructions differ from the reference file.' : 'Instructions are empty.',
        1, 'Review differences before running sync.');
    }
  }
}

export function checkIgnore({ rootDir, local }, add) {
  const text = local.includes('.gitignore') ? read(rootDir, '.gitignore') : '';
  const patterns = text.split(/\r?\n/).map(line => line.trimEnd())
    .filter(line => line && !line.startsWith('#')).map(line => {
      const negate = line.startsWith('!');
      const pattern = negate ? line.slice(1) : line;
      const base = pattern.replace(/\/$/, '').includes('/') ? '' : '**/';
      return { negate, directory: pattern.endsWith('/'), regex: glob(base + pattern) };
    });
  for (const file of sensitive.filter(f => local.includes(f))) {
    let ignored = false;
    for (const { negate, directory, regex } of patterns) {
      const candidate = directory ? file.split('/').slice(0, -1).join('/') : file;
      if (candidate && regex.test(candidate)) ignored = !negate;
    }
    if (!ignored) add('AD007', 'warn', file, 'Local file is not ignored.', 1, 'Add it to .gitignore.');
  }
}
