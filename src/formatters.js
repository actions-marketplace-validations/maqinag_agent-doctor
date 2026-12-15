function physicalLocation({ file, line }) {
  return {
    artifactLocation: { uri: file.split('/').map(encodeURIComponent).join('/') },
    region: { startLine: line ?? 1 },
  };
}

function sarif({ version, findings, fixed }) {
  const driver = {
    name: 'agent-doctor',
    version,
    informationUri: 'https://github.com/maqinag/agent-doctor',
    rules: [...new Set(findings.map(f => f.ruleId))].map(id => ({ id })),
  };
  const results = findings.map(({ ruleId, severity, file, line, message, suggestion, related }) => ({
    ruleId,
    level: { error: 'error', warn: 'warning', info: 'note' }[severity],
    message: { text: [message, suggestion].filter(Boolean).join(' ') },
    locations: [{ physicalLocation: physicalLocation({ file, line }) }],
    ...(related && { relatedLocations: [{ id: 1, physicalLocation: physicalLocation(related) }] }),
  }));
  return {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [{ tool: { driver }, results, ...(fixed && { properties: { fixed } }) }],
  };
}

export function formatReport(report, format = 'text', { color = process.stdout.isTTY } = {}) {
  if (format === 'json') return JSON.stringify(report, null, 2);
  if (format === 'sarif') return JSON.stringify(sarif(report), null, 2);
  if (format !== 'text') throw new Error('Expected text, json or sarif.');
  const paint = (code, text) => color && process.env.NO_COLOR === undefined
    ? `\x1b[${code}m${text}\x1b[0m` : text;
  const groups = new Map();
  for (const finding of report.findings) {
    if (!groups.has(finding.file)) groups.set(finding.file, []);
    groups.get(finding.file).push(finding);
  }
  const lines = [];
  if (report.fixed) {
    lines.push(`Fixed: ${report.fixed.length}`);
    for (const { ruleId, file } of report.fixed) lines.push(`  ${ruleId}  ${file}`);
  }
  for (const [file, entries] of groups) {
    lines.push(paint(1, file));
    for (const { severity, ruleId, message, line, suggestion } of entries) {
      const level = paint({ error: 31, warn: 33, info: 36 }[severity], severity);
      lines.push(`  ${level} ${ruleId}${line ? ` (line ${line})` : ''}  ${message}`);
      if (suggestion) lines.push(`    ${suggestion}`);
    }
    lines.push('');
  }
  const { errors, warnings, info } = report.summary;
  lines.push(`${errors} errors, ${warnings} warnings, ${info} info`);
  return lines.join('\n');
}
