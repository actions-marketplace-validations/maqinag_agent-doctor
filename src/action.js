import fs from 'node:fs';
import path from 'node:path';
import { checkWorkspace, formatReport, syncInstructions } from './index.js';
import { writablePath } from './backup.js';

function boolean(value) {
  if (value !== 'true' && value !== 'false') throw new Error('Expected true or false.');
  return value === 'true';
}

function run() {
  const { AUDIT_PATH, AUDIT_FORMAT, AUDIT_SARIF, GITHUB_OUTPUT } = process.env;
  const strict = boolean(process.env.AUDIT_STRICT);
  const sync = boolean(process.env.AUDIT_SYNC);
  const nested = boolean(process.env.AUDIT_NESTED ?? 'false');
  const report = checkWorkspace(AUDIT_PATH, { nested });
  const { errors, warnings } = report.summary;
  fs.appendFileSync(GITHUB_OUTPUT, `errors=${errors}\nwarnings=${warnings}\n`);

  // Code Scanning resolves artifact URIs from the repository root.
  const prefix = path.relative(process.cwd(), report.rootDir).split(path.sep).join('/');
  const sarif = () => formatReport(prefix ? {
    ...report, findings: report.findings.map(f => ({
      ...f, file: prefix + '/' + f.file,
      related: f.related && { ...f.related, file: prefix + '/' + f.related.file },
    })),
  } : report, 'sarif');
  console.log(AUDIT_FORMAT === 'sarif' ? sarif() : formatReport(report, AUDIT_FORMAT, { color: false }));
  if (AUDIT_SARIF) {
    if (/[\r\n]/.test(AUDIT_SARIF)) throw new Error('Invalid SARIF path.');
    const dest = writablePath(process.cwd(), AUDIT_SARIF);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, sarif() + '\n');
    fs.appendFileSync(GITHUB_OUTPUT, `sarif-file=${AUDIT_SARIF}\n`);
  }
  const drift = sync ? syncInstructions(report.rootDir, { check: true }).drift : [];
  for (const file of drift) console.error('Out of sync:', file);
  return errors || (strict && warnings) || drift.length ? 1 : 0;
}

try {
  process.exitCode = run();
} catch (error) {
  console.error('agent-doctor:', error.code ?? error.message);
  process.exitCode = 2;
}
