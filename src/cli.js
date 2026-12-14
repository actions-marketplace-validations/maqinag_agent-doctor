import { parseArgs } from 'node:util';
import { checkWorkspace, formatReport, initWorkspace, listWorkspace, syncInstructions, version } from './index.js';

const help = `agent-doctor ${version} — audit and sync AI coding agent configurations

Usage:
  agent-doctor check [dir] [--format text|json|sarif] [--strict] [--fix] [--config path] [--no-color]
  agent-doctor sync [dir] [--from file] [--targets csv] [--dry-run] [--check] [--no-color]
  agent-doctor list [dir] [--format text|json] [--no-color]
  agent-doctor init [dir] [--force]
  agent-doctor --help, -h
  agent-doctor --version, -v

Sync overwrites selected files. Preview with --dry-run or detect drift with --check.
Targets: claude,cursor,copilot,gemini,windsurf. Default source: AGENTS.md.
Exit codes: 0 success, 1 findings or drift, 2 usage or operational error.`;

const flag = { type: 'boolean' };
const string = { type: 'string' };
const commands = {
  check: { format: string, strict: flag, fix: flag, config: string, 'no-color': flag },
  sync: { from: string, targets: string, 'dry-run': flag, check: flag, 'no-color': flag },
  list: { format: string, 'no-color': flag },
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
    if (positionals.length > 1) throw new Error('Expected at most one directory.');
    const [dir = '.'] = positionals;
    const format = values.format ?? 'text';
    if (command === 'check') {
      if (!['text', 'json', 'sarif'].includes(format)) throw new Error('Expected text, json or sarif.');
      const report = checkWorkspace(dir, values);
      console.log(formatReport(report, format, { color: !values['no-color'] && process.stdout.isTTY }));
      return report.summary.errors || (values.strict && report.summary.warnings) ? 1 : 0;
    }
    if (command === 'list') {
      const files = listWorkspace(dir);
      if (format === 'json') console.log(JSON.stringify(files, null, 2));
      else if (format === 'text') {
        for (const [key, paths] of Object.entries(files)) {
          if (Array.isArray(paths)) console.log(`${key}:\n${paths.map(p => '  ' + p).join('\n')}`);
        }
      } else throw new Error('Expected text or json.');
    } else if (command === 'init') {
      console.log('Created', initWorkspace(dir, values));
    } else {
      const dryRun = values['dry-run'];
      const { drift } = syncInstructions(dir, { ...values, dryRun });
      const action = values.check ? 'Out of sync' : dryRun ? 'Would update' : 'Updated';
      for (const file of drift) console.log(`${action}: ${file}`);
      if (!drift.length) console.log('All targets are in sync.');
      if (values.check && drift.length) return 1;
    }
    return 0;
  } catch (error) {
    console.error('agent-doctor:', error.code ?? error.message);
    return 2;
  }
}
