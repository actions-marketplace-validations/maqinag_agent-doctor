import { listWorkspace, read, resolveAudit } from './discovery.js';
import { version } from './version.js';
import { checkConflicts } from './checks/conflicts.js';
import { checkMcp } from './checks/mcp.js';
import { applyFixes } from './fix.js';
import { scanSecrets, checkIgnore, checkInstructions, checkSkill } from './checks/content.js';

export { listWorkspace };
export { listBackups, rollbackLatest } from './backup.js';
export { initWorkspace, syncInstructions } from './sync.js';
export { formatReport } from './formatters.js';
export { version };
export { initCiWorkflow } from './ci.js';

export function checkGlobal(options = {}) {
  return checkWorkspace(undefined, { ...options, global: true });
}

export function checkWorkspace(dir, options = {}) {
  if (options.global && options.fix) throw new Error('--fix cannot be used with --global. Global audits are read-only.');
  const { files, config, configPath } = resolveAudit(dir, options);
  const { rootDir } = files;
  const findings = [];
  const summary = { errors: 0, warnings: 0, info: 0 };
  function add(ruleId, severity, file, message, line, suggestion, related) {
    if (config.ignoreRules.includes(ruleId)) return;
    findings.push({ ruleId, severity, file, message, ...(line && { line }), ...(suggestion && { suggestion }), ...(related && { related }) });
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
  for (const file of files.mcp) checkMcp(file, read(rootDir, file), rootDir, env, add, options);
  for (const file of files.skills) checkSkill(file, load(file).text, add);
  if (options.global) return { version, rootDir, summary, findings };
  const instructions = files.instructions.map(load);
  const index = instructions.findIndex(item => item.file === config.sync.from);
  if (index > 0) instructions.unshift(...instructions.splice(index, 1));
  checkInstructions(instructions, add, config.sync.from);
  if (options.nested) checkConflicts(instructions, add);
  checkIgnore(files, add);
  if (options.fix) {
    const fixed = applyFixes(files, config, findings, configPath);
    return { ...checkWorkspace(rootDir, { ...options, fix: false }), fixed };
  }
  return { version, rootDir, summary, findings };
}
