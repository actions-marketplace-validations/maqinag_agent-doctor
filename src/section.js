const start = '<!-- agent-doctor:shared:start -->';
const end = '<!-- agent-doctor:shared:end -->';
const marker = 'agent-doctor:shared:';
const sourceLine = /^<!-- agent-doctor:shared:from (.+?) -->\r?\n/;

// Do not treat marker examples inside fenced Markdown as writable instructions.
function openFence(text) {
  let fence;
  for (const line of text.split(/\r?\n/)) {
    const match = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (!match) continue;
    if (!fence) fence = match[1];
    else if (match[1].startsWith(fence) && !match[2].trim()) fence = undefined;
  }
  return Boolean(fence);
}

export function sharedSection(text) {
  if (!text.includes(marker)) return null;
  const invalid = { invalid: true };
  const open = text.indexOf(start);
  const close = text.indexOf(end);
  if (open < 0 || close <= open) return invalid;
  const prefix = text.slice(0, open);
  const suffix = text.slice(close + end.length);
  if ((prefix && !prefix.endsWith('\n')) || (suffix && !/^\r?\n/.test(suffix))) return invalid;
  const inner = text.slice(open + start.length, close);
  if (!/^\r?\n/.test(inner) || !inner.endsWith('\n')) return invalid;
  if (openFence(prefix) || openFence(inner)) return invalid;
  const content = inner.replace(/^\r?\n/, '');
  const source = sourceLine.exec(content);
  const body = content.slice(source?.[0].length ?? 0);
  if ([prefix, body, suffix].some(part => part.includes(marker))) return invalid;
  return { prefix, suffix, body, from: source?.[1] ?? 'AGENTS.md' };
}

export function validSectionSource(label, source) {
  return !source.includes(marker) && !label.includes(marker) && !openFence(source);
}

export function renderSection(text, section, label, source) {
  if (!validSectionSource(label, source)) throw new Error('Reserved marker or unclosed Markdown fence in source.');
  if (!section && openFence(text)) throw new Error('Unclosed Markdown fence in target.');
  const nl = text.match(/\r?\n/)?.[0] ?? source.match(/\r?\n/)?.[0] ?? '\n';
  const origin = label === 'AGENTS.md' ? '' : '<!-- agent-doctor:shared:from ' + label + ' -->' + nl;
  const body = source.replace(/\r?\n/g, nl);
  const block = start + nl + origin + body + (body.endsWith('\n') ? '' : nl) + end;
  if (section) return section.prefix + block + section.suffix;
  const gap = !text ? '' : text.endsWith('\n') ? nl : nl + nl;
  return text + gap + block + nl;
}
