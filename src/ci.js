import fs from 'node:fs';
import path from 'node:path';
import { writablePath } from './backup.js';
import { version } from './version.js';

export function initCiWorkflow(dir = '.', { force, sarif, strict, syncCheck, nested } = {}) {
  const file = writablePath(path.resolve(dir), '.github/workflows/agent-doctor.yml');
  if (!force && fs.existsSync(file)) throw new Error('Workflow exists. Use --force to replace it.');

  const inputs = [];
  if (strict) inputs.push("strict: 'true'");
  if (syncCheck) inputs.push("sync-check: 'true'");
  if (nested) inputs.push("nested: 'true'");
  if (sarif) inputs.push('sarif-file: agent-doctor.sarif');

  let workflow = `name: Agent Doctor
on: [push, pull_request]

permissions:
  contents: read${sarif ? '\n  security-events: write\n  actions: read' : ''}

jobs:
  audit:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: maqinag/agent-doctor@v${version}
        id: doctor
`;
  if (inputs.length) workflow += '        with:\n          ' + inputs.join('\n          ') + '\n';
  if (sarif) workflow += `      - uses: github/codeql-action/upload-sarif@v3
        if: \${{ !cancelled() && steps.doctor.outputs.sarif-file != '' }}
        with:
          sarif_file: \${{ steps.doctor.outputs.sarif-file }}
`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, workflow, { flag: force ? 'w' : 'wx' });
  return file;
}
