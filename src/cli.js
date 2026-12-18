import { parseArgs } from 'node:util';
import { listBackups, rollbackLatest, checkWorkspace, formatReport, initCiWorkflow, initWorkspace, listWorkspace, syncInstructions, version } from './index.js';

const help = `agent-doctor ${version} — audit and sync AI coding agent configurations

Usage:
  agent-doctor check [dir] [--nested] [--format text|json|sarif] [--strict] [--fix] [--config path] [--no-color]
  agent-doctor check --global [--home dir] [--format text|json|sarif] [--strict] [--no-color]
  agent-doctor sync [dir] [--from file] [--targets csv] [--mode full|section] [--force] [--dry-run] [--diff] [--plan] [--check] [--format text|json] [--config path] [--no-color]
  agent-doctor backup list [dir]
  agent-doctor rollback [dir] --latest
  agent-doctor list [dir] [--nested] [--format text|json] [--config path] [--no-color]
  agent-doctor list --global [--home dir] [--format text|json] [--config path] [--no-color]
  agent-doctor init-ci [dir] [--force] [--sarif] [--strict] [--sync-check] [--nested]
  agent-doctor init [dir] [--force]
  agent-doctor --help, -h
  agent-doctor --version, -v

Sync defaults to full replacement. Use --mode section to preserve local text outside the shared block.
Use --nested with project check/list to discover AGENTS.md in subdirectories. Check also flags conflicting rules (AD009).
Preview paths with --dry-run or --plan, view file contents with --diff, or fail on drift with --check.
Targets: claude,cursor,copilot,gemini,windsurf. Default source: AGENTS.md.
Exit codes: 0 success, 1 findings or drift, 2 usage or operational error.`;

const flag = { type: 'boolean' };
const string = { type: 'string' };
const commands = {
  check: { nested: flag, global: flag, home: string, format: string, strict: flag, fix: flag, config: string, 'no-color': flag },
  backup: {},
  rollback: { latest: flag },
  sync: { config: string, mode: string, format: string, force: flag, from: string, targets: string, 'dry-run': flag, diff: flag, plan: flag, check: flag, 'no-color': flag },
  list: { config: string, nested: flag, global: flag, home: string, format: string, 'no-color': flag },
  'init-ci': { force: flag, sarif: flag, strict: flag, 'sync-check': flag, nested: flag },
  init: { force: flag },
};

export function runCli(args) {
  try {
    if (!args.length || args.includes('--help') || args.includes('-h')) {
      console.log(help);
      return 0;
    }
    if (args.includes('--version') || args.includes('-v')) {
      console.log(version);
      return 0;
    }
    const [command, ...rest] = args;
    if (!Object.hasOwn(commands, command)) throw new Error('Unknown command. See --help.');
    const { values, positionals } = parseArgs({
      args: rest, options: commands[command], allowPositionals: true,
    });
    if (command === 'backup' && positionals.shift() !== 'list') throw new Error('Expected backup list [dir].');
    if (positionals.length > 1) throw new Error('Expected at most one directory.');
    if (values.home !== undefined && !values.global) throw new Error('--home requires --global.');
    if (values.global && positionals.length) throw new Error('Use --home to select a directory with --global.');
    const [dir = '.'] = positionals;
    const format = values.format ?? 'text';
    if (command === 'check') {
      if (!['text', 'json', 'sarif'].includes(format)) throw new Error('Expected text, json or sarif.');
      const report = checkWorkspace(dir, { ...values, homeDir: values.home });
      console.log(formatReport(report, format, { color: !values['no-color'] && process.stdout.isTTY }));
      return report.summary.errors || (values.strict && report.summary.warnings) ? 1 : 0;
    }
    if (command === 'backup') {
      const records = listBackups(dir);
      if (!records.length) console.log('No backups.');
      for (const { id, status } of records) {
        console.log(new Date(Number(id.slice(0, 13))).toISOString(), status, id);
      }
    } else if (command === 'rollback') {
      if (!values.latest) throw new Error('Specify --latest to restore the last available backup.');
      console.log('Restored:', rollbackLatest(dir));
    } else if (command === 'list') {
      const files = listWorkspace(dir, { config: values.config, nested: values.nested, global: values.global, homeDir: values.home });
      if (format === 'json') console.log(JSON.stringify(files, null, 2));
      else if (format === 'text') {
        for (const [key, paths] of Object.entries(files)) {
          if (Array.isArray(paths)) console.log(`${key}:\n${paths.map(p => '  ' + p).join('\n')}`);
        }
      } else throw new Error('Expected text or json.');
    } else if (command === 'init-ci') {
      console.log('Created', initCiWorkflow(dir, { ...values, syncCheck: values['sync-check'] }));
    } else if (command === 'init') {
      console.log('Created', initWorkspace(dir, values));
    } else {
      if (!['text', 'json'].includes(format)) throw new Error('Expected text or json.');
      const dryRun = values['dry-run'] || values.diff;
      const result = syncInstructions(dir, { ...values, dryRun });
      const { drift, diffs, protectedFiles, backup, plan } = result;
      const exitCode = values.check && drift.length ? 1 : 0;
      if (format === 'json') {
        const status = backup ? 'updated' : drift.length ? 'drift' : 'in-sync';
        console.log(JSON.stringify({ status, ...result, protectedFiles: protectedFiles ?? [] }, null, 2));
        return exitCode;
      }
      if (plan) {
        const titles = { create: 'Create', update: 'Update', unchanged: 'Unchanged', protected: 'Protected' };
        const reasons = {
          'other-source': 'managed from a different source',
          'shared-section': 'contains shared-section markers; full mode replaces the whole file',
          unmanaged: 'existing file is not managed by agent-doctor',
        };
        console.log('Sync plan (' + plan.mode + ') from ' + JSON.stringify(result.from) + ':');
        if (plan.sourceState === 'blank') console.log('Source is blank; a real sync would refuse to write.');
        for (const { target, file, status, reason } of plan.targets) {
          console.log(titles[status] + ': ' + file + ' (' + target + ')' + (reason ? ' — ' + reasons[reason] : ''));
        }
        return exitCode;
      }
      if (backup) console.log('Backup:', backup);
      if (protectedFiles && (dryRun || values.check)) console.log('Protected (requires --force):', protectedFiles.join(', '));
      const action = values.check ? 'Out of sync' : dryRun ? 'Would update' : 'Updated';
      for (const file of drift) {
        console.log(`${action}: ${file}`);
        if (diffs) console.log(diffs[file]);
      }
      if (!drift.length) console.log('All targets are in sync.');
      return exitCode;
    }
    return 0;
  } catch (error) {
    console.error('agent-doctor:', error.code ?? error.message);
    return 2;
  }
}
