import fs from 'node:fs';
import path from 'node:path';

export const configName = '.agent-doctor.json';
export const sensitive = ['.env', '.claude/settings.local.json', '.codex/auth.json'];
export const targets = {
  claude: 'CLAUDE.md',
  cursor: '.cursorrules',
  copilot: '.github/copilot-instructions.md',
  gemini: 'GEMINI.md',
  windsurf: '.windsurfrules',
};
export const defaults = {
  ignoreRules: [],
  ignorePaths: [],
  sync: { from: 'AGENTS.md', targets: Object.keys(targets) },
};

export function workspace(dir = '.') {
  const root = path.resolve(dir);
  if (!fs.statSync(root, { throwIfNoEntry: false })?.isDirectory()) {
    throw new Error('Workspace directory does not exist.');
  }
  return root;
}

// Check every component, including parent junctions, before reading or writing.
export function localPath(root, file) {
  const relative = path.relative(root, path.resolve(root, file));
  if (!relative || path.isAbsolute(relative) || /^\.\.(?:[\\/]|$)/.test(relative)) {
    throw new Error('Expected a file inside the workspace.');
  }
  let current = root;
  for (const part of relative.split(path.sep)) {
    current = path.join(current, part);
    if (fs.lstatSync(current, { throwIfNoEntry: false })?.isSymbolicLink()) {
      throw new Error('Refusing to follow a workspace symlink.');
    }
  }
  return current;
}

export function read(root, file) {
  return fs.readFileSync(localPath(root, file), 'utf8').replace(/^\uFEFF/, '');
}

export function loadConfig(root, config) {
  const file = config ?? configName;
  if (!config && !fs.existsSync(localPath(root, file))) return defaults;
  let data;
  try {
    data = JSON.parse(read(root, file));
  } catch {
    throw new Error('Cannot read configuration. Check its path and JSON syntax.');
  }
  const object = value => value && typeof value === 'object' && !Array.isArray(value);
  const strings = value => Array.isArray(value) && value.every(x => typeof x === 'string' && x.length);
  if (!object(data) || (data.sync !== undefined && !object(data.sync))) {
    throw new Error('Expected configuration and sync to be objects.');
  }
  const merged = { ...defaults, ...data, sync: { ...defaults.sync, ...data.sync } };
  if (![merged.ignoreRules, merged.ignorePaths, merged.sync.targets].every(strings)
      || typeof merged.sync.from !== 'string' || !merged.sync.from) {
    throw new Error('Invalid ignoreRules, ignorePaths, sync.from or sync.targets.');
  }
  return merged;
}

// Root-relative ignore paths. A directory matches all its descendants.
export function glob(pattern) {
  const source = pattern.replace(/^\.\//, '').replace(/^\/|\/$/g, '')
    .replace(/[.+^$(){}|[\]\\]/g, '\\$&')
    .replace(/\*\*\/|\*\*|\*|\?/g, token => ({
      '**/': '(?:.*/)?', '**': '.*', '*': '[^/]*', '?': '[^/]',
    })[token]);
  return new RegExp(`^${source}(?:/|$)`);
}

export function listWorkspace(dir, options = {}) {
  const root = workspace(dir);
  return discover(root, loadConfig(root, options.config));
}

export function discover(rootDir, config) {
  const ignored = config.ignorePaths.map(glob);
  const visible = file => !ignored.some(re => re.test(file));
  const exists = file => visible(file) &&
    fs.statSync(localPath(rootDir, file), { throwIfNoEntry: false })?.isFile();
  function children(folder) {
    if (!visible(folder) || !fs.existsSync(localPath(rootDir, folder))) return [];
    return fs.readdirSync(localPath(rootDir, folder), { withFileTypes: true });
  }
  const instructions = ['AGENTS.md', ...Object.values(targets)];
  if (!instructions.includes(config.sync.from)) instructions.push(config.sync.from);
  for (const entry of children('.cursor/rules')) {
    if (entry.isFile() && entry.name.endsWith('.mdc')) instructions.push(`.cursor/rules/${entry.name}`);
  }
  const skills = [];
  for (const folder of ['.agents/skills', '.claude/skills', '.codex/skills']) {
    for (const entry of children(folder)) {
      if (entry.isDirectory()) skills.push(`${folder}/${entry.name}/SKILL.md`);
    }
  }
  return {
    rootDir,
    instructions: [...new Set(instructions)].filter(exists).sort(),
    mcp: ['.mcp.json', '.cursor/mcp.json', '.vscode/mcp.json', '.codex/config.toml'].filter(exists),
    skills: skills.filter(exists).sort(),
    local: [configName, '.gitignore', ...sensitive].filter(exists),
  };
}
