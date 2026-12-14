import { createRequire } from 'node:module';
import { discover, listWorkspace, loadConfig, read, workspace } from './discovery.js';
import { checkMcp } from './checks/mcp.js';
import { applyFixes } from './fix.js';
import { scanSecrets, checkIgnore, checkInstructions, checkSkill } from './checks/content.js';

export { listWorkspace };
export { listBackups, rollbackLatest } from './backup.js';
export { initWorkspace, syncInstructions } from './sync.js';
export { formatReport } from './formatters.js';
export const { version } = createRequire(import.meta.url)('../package.json');

export function checkWorkspace(dir, options = {}) {
  const rootDir = workspace(dir);
  const config = loadConfig(rootDir, options.config);
  const files = discover(rootDir, config);
  const findings = [];
  const summary = { errors: 0, warnings: 0, info: 0 };
  function add(ruleId, severity, file, message, line, suggestion) {
    if (config.ignoreRules.includes(ruleId)) return;
    findings.push({ ruleId, severity, file, message, ...(line && { line }), ...(suggestion && { suggestion }) });
    summary[{ error: 'errors', warn: 'warnings', info: 'info' }[severity]]++;
  }

  const env = new Set();
  if (files.local.includes('.env')) {
    for (const match of read(rootDir, '.env').matchAll(/^[ \t]*(?:export\s+)?([A-Za-z_]\w*)\s*=/gm)) {
      env.add(match[1]);
    }
  }
  function load(file) {
    const text = read(rootDir, file);
    scanSecrets(file, text, add);
    return { file, text };
  }
  for (const file of files.mcp) checkMcp(file, load(file).text, rootDir, env, add);
  for (const file of files.skills) checkSkill(file, load(file).text, add);
  const instructions = files.instructions.map(load);
  const index = instructions.findIndex(item => item.file === config.sync.from);
  if (index > 0) instructions.unshift(...instructions.splice(index, 1));
  checkInstructions(instructions, add);
  checkIgnore(files, add);
  if (options.fix) {
    const fixed = applyFixes(files, config, findings);
    return { ...checkWorkspace(rootDir, { ...options, fix: false }), fixed };
  }
  return { version, rootDir, summary, findings };
}
