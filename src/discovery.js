import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const configName = '.agent-doctor.json';
export const sensitive = ['.env', '.claude/settings.local.json', '.codex/auth.json'];
const localFiles = [configName, '.gitignore', ...sensitive];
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

function pathKey(file) {
  const resolved = path.resolve(file);
  if (process.platform === 'win32') {
    const { root } = path.parse(resolved);
    return root.toLowerCase().replaceAll('\\', '/') + resolved.slice(root.length).split(path.sep)
      .map(part => part.split(':')[0].replace(/[. ]+$/, '').toLowerCase()).join('/');
  }
  return process.platform === 'darwin' ? resolved.toLowerCase() : resolved;
}

export function samePath(a, b) {
  return pathKey(a) === pathKey(b);
}

// Source protection is independent of audit visibility and ignorePaths.
export function isLocalSource(root, file) {
  const parts = path.relative(root, path.resolve(root, file)).toLowerCase().split(path.sep);
  // Win32 accepts trailing dots/spaces and NTFS stream suffixes.
  const relative = process.platform === 'win32'
    ? parts.map(part => part.split(':')[0].replace(/[. ]+$/, '')).join('/') : parts.join('/');
  return path.posix.basename(relative).startsWith('.env.')
    || localFiles.some(name => relative === name || relative.endsWith('/' + name));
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
  if (data.sync?.mode !== undefined && !['full', 'section'].includes(data.sync.mode)) {
    throw new Error('Invalid sync.mode. Choose full or section.');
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

export function resolveAudit(dir, options) {
  if (options.global && options.nested) throw new Error('--nested cannot be used with --global.');
  const rootDir = workspace(options.global ? options.homeDir ?? os.homedir() : dir);
  const loaded = loadConfig(rootDir, options.config);
  const configPath = path.resolve(rootDir, options.config ?? configName);
  // Use the same workspace-relative source label as sync before filtering and deduplication.
  const from = path.relative(rootDir, path.resolve(rootDir, loaded.sync.from)).split(path.sep).join('/');
  const config = { ...loaded, sync: { ...loaded.sync, from } };
  const files = discover(rootDir, config, options.global, options.nested, configPath);
  return { config, configPath, files };
}

export function listWorkspace(dir, options = {}) {
  return resolveAudit(dir, options).files;
}

function hasServerMap(root, file) {
  const text = read(root, file);
  try {
    const data = JSON.parse(text);
    return data != null && (Object.hasOwn(data, 'mcpServers') || Object.hasOwn(data, 'servers'));
  } catch {
    // Let AD001 diagnose broken settings only when an MCP key is present.
    return /"(?:mcpServers|servers)"\s*:/.test(text);
  }
}

const skipFolders = new Set(['.git', '.hg', '.svn', 'node_modules', '.venv', '__pycache__']);

function nestedInstructions(root, visible) {
  const found = [];
  const pending = [''];
  while (pending.length) {
    const folder = pending.pop();
    const dir = folder ? localPath(root, folder) : root;
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    if (folder && entries.some(entry => entry.name === '.git')) continue;
    for (const entry of entries) {
      const file = folder ? folder + '/' + entry.name : entry.name;
      if (entry.isSymbolicLink() || !visible(file)) continue;
      if (entry.isDirectory() && !skipFolders.has(entry.name) && visible(file + '/')) pending.push(file);
      if (folder && entry.isFile() && entry.name === 'AGENTS.md') found.push(file);
    }
  }
  return found;
}

export function discover(rootDir, config, global = false, nested = false, configPath = path.resolve(rootDir, configName)) {
  const ignored = config.ignorePaths.map(glob);
  const visible = file => !ignored.some(re => re.test(file));
  const exists = file => visible(file) &&
    fs.statSync(localPath(rootDir, file), { throwIfNoEntry: false })?.isFile();
  function children(folder) {
    if (!visible(folder) || !fs.existsSync(localPath(rootDir, folder))) return [];
    return fs.readdirSync(localPath(rootDir, folder), { withFileTypes: true });
  }
  const skills = [];
  const skillRoots = [
    '.agents/skills', '.claude/skills', '.codex/skills', '.cursor/skills', '.gemini/skills',
    global ? '.copilot/skills' : '.github/skills',
  ];
  for (const folder of skillRoots) {
    for (const entry of children(folder)) {
      if (entry.isDirectory()) skills.push(`${folder}/${entry.name}/SKILL.md`);
    }
  }
  const skillFiles = skills.filter(exists).sort();
  if (global) {
    const mcp = [
      '.codex/config.toml', '.cursor/mcp.json', '.codeium/windsurf/mcp_config.json',
      '.copilot/mcp-config.json', '.gemini/antigravity/mcp_config.json',
    ].filter(exists);
    for (const file of ['.claude/settings.json', '.claude.json', '.gemini/settings.json']) {
      if (exists(file) && hasServerMap(rootDir, file)) mcp.push(file);
    }
    return { rootDir, instructions: [], mcp, skills: skillFiles, local: [] };
  }
  const instructions = ['AGENTS.md', ...Object.values(targets)];
  const { from } = config.sync;
  if (!isLocalSource(rootDir, from) && !samePath(path.resolve(rootDir, from), configPath)) instructions.push(from);
  if (nested) instructions.push(...nestedInstructions(rootDir, visible));
  for (const entry of children('.cursor/rules')) {
    if (entry.isFile() && entry.name.endsWith('.mdc')) instructions.push(`.cursor/rules/${entry.name}`);
  }
  const mcp = [
    '.mcp.json', '.cursor/mcp.json', '.vscode/mcp.json', '.codex/config.toml',
    '.codeium/windsurf/mcp_config.json', '.copilot/mcp-config.json',
  ].filter(exists);
  for (const file of ['.claude/settings.json', '.gemini/settings.json']) {
    if (exists(file) && hasServerMap(rootDir, file)) mcp.push(file);
  }
  return {
    rootDir,
    instructions: [...new Set(instructions)].filter(exists).sort(),
    mcp,
    skills: skillFiles,
    local: localFiles.filter(exists),
  };
}
