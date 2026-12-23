import fs from 'node:fs';
import path from 'node:path';
import { parseToml } from './toml.js';
import { containsSecret, scanSecrets } from './content.js';

function executable(command, root) {
  const win = process.platform === 'win32';
  const dirs = path.isAbsolute(command) || command.includes('/') || (win && command.includes('\\'))
    ? [root] : (process.env.PATH ?? '').split(path.delimiter).map(dir => dir.replace(/^"|"$/g, '')).filter(Boolean);
  const extensions = win ? (process.env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';') : [];
  for (const dir of dirs) {
    const base = path.resolve(root, dir, command);
    for (const ext of ['', ...extensions]) {
      try {
        if (!fs.statSync(base + ext, { throwIfNoEntry: false })?.isFile()) continue;
        fs.accessSync(base + ext, fs.constants.X_OK);
        return true;
      } catch {
        // Continue searching if this candidate is inaccessible.
      }
    }
  }
  return false;
}

const varRef = /\$(?:\{(?:env:)?([A-Za-z_]\w*)\}|([A-Za-z_]\w*))/g;

function resolveCommand(command) {
  let unresolved = false;
  const resolved = command.replace(varRef, (full, braced, bare) => {
    const key = braced ?? bare;
    if (!Object.hasOwn(process.env, key) || !process.env[key]) {
      unresolved = true;
      return full;
    }
    return process.env[key];
  });
  return unresolved ? null : resolved;
}

function* references(value) {
  if (typeof value === 'string') {
    for (const match of value.matchAll(varRef)) {
      yield match[1] ?? match[2];
    }
  } else if (value && typeof value === 'object') {
    for (const child of Object.values(value)) yield* references(child);
  }
}

const object = value => value && typeof value === 'object' && !Array.isArray(value);
const string = value => typeof value === 'string' && value.trim();

const homePath = /(?:^|=)(?:[a-z]:[\\/]users[\\/]|\/(?:Users|home)\/)[^\\/]+/i;

function checkPaths(server, label, file, add) {
  for (const field of ['command', 'args', 'cwd', 'env']) {
    const value = server[field];
    const paths = object(value) || Array.isArray(value) ? Object.values(value) : [value];
    if (paths.some(p => typeof p === 'string' && homePath.test(p))) {
      add('AD008', 'warn', file, `${label} uses a machine-specific absolute path in ${field}.`, undefined,
        'Use a workspace-relative path, a command on PATH or an environment variable such as ${HOME}.');
    }
  }
}

function* directEnvRefs(server) {
  if (string(server.bearer_token_env_var)) yield server.bearer_token_env_var.trim();
  if (object(server.env_http_headers)) {
    for (const key of Object.values(server.env_http_headers)) {
      if (string(key)) yield key.trim();
    }
  }
  if (Array.isArray(server.env_vars)) {
    for (const key of server.env_vars) {
      if (string(key)) yield key.trim();
    }
  }
}

export function checkMcp(file, text, root, env, add, { global = false } = {}) {
  let data;
  const toml = file.endsWith('.toml');
  try {
    data = toml ? parseToml(text) : JSON.parse(text);
  } catch {
    scanSecrets(file, text, add);
    return add('AD001', 'error', file, toml ? 'Invalid TOML syntax.' : 'Invalid JSON syntax.');
  }
  scanSecrets(file, text, add, data);
  // Codex also uses this file for model and UI preferences.
  if (toml && !['mcp_servers', 'mcpServers', 'servers'].some(key => Object.hasOwn(data, key))) return;
  const servers = data?.mcpServers ?? data?.servers ?? (toml && data.mcp_servers);
  if (!object(servers)) return add('AD001', 'error', file, 'Missing or invalid MCP server map.');
  for (const [index, [name, server]] of Object.entries(servers).entries()) {
    const safe = name.trim() && name.length <= 48 && !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(name)
      && !containsSecret(name, { embedded: true });
    const label = safe ? `Server "${name}"` : `Server #${index + 1}`;
    if (!global && object(server)) checkPaths(server, label, file, add);
    const urls = [server?.url, server?.serverUrl, server?.httpUrl];
    if (!object(server) || !(string(server.command) || urls.some(string))) {
      add('AD001', 'error', file, `${label} requires a command or URL.`);
      continue;
    }
    if (server.enabled === false || server.disabled === true) continue;
    if (string(server.command)) {
      const resolved = resolveCommand(server.command);
      if (resolved !== null && !executable(resolved, root)) {
        add('AD002', 'warn', file, `${label} executable not found.`, undefined,
          'Check the command path and PATH.');
      }
    }
    const fields = [server.command, server.cwd, server.env, server.headers, server.http_headers, server.args, ...urls];
    const refs = new Set([...references(fields), ...directEnvRefs(server)]);
    for (const key of refs) {
      if (!Object.hasOwn(process.env, key) && !env.has(key)) {
        const variable = containsSecret(key, { embedded: true }) ? '[REDACTED]' : key;
        add('AD003', 'warn', file, `${label} references an unset variable ${variable}.`);
      }
    }
  }
}
