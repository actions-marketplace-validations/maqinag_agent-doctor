import { containsSecret } from './checks/content.js';

function lines(text) {
  return text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
}

function render(line) {
  const safe = line.replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, c => '\\x' + c.charCodeAt(0).toString(16).padStart(2, '0'));
  return safe.endsWith('\n') ? safe.slice(0, -1) : safe + '\n\\ No newline at end of file';
}

// Trim common edges before computing a longest common subsequence.
// For large changes, show one replacement block to bound memory usage.
export function previewDiff(before, after) {
  if ([before, after].some(text => containsSecret(text, { embedded: true }) || /[\0\uFFFD]/.test(text))) {
    return '[REDACTED] Possible credential or binary content.';
  }
  const a = lines(before);
  const b = lines(after);
  let start = 0;
  while (start < a.length && a[start] === b[start]) start++;
  while (a.length > start && b.length > start && a.at(-1) === b.at(-1)) {
    a.pop();
    b.pop();
  }

  const rows = a.length - start;
  const cols = b.length - start;
  const output = [];
  let i = start;
  let j = start;
  if (!rows || !cols || rows * cols > 1_000_000) {
    output.push('@@ -' + (start + 1) + ' +' + (start + 1) + ' @@');
    while (i < a.length) output.push('-' + render(a[i++]));
    while (j < b.length) output.push('+' + render(b[j++]));
    return output.join('\n');
  }

  const width = cols + 1;
  const lengths = new Uint32Array((rows + 1) * width);
  const index = (x, y) => (x - start) * width + y - start;
  for (let x = a.length - 1; x >= start; x--) {
    for (let y = b.length - 1; y >= start; y--) {
      lengths[index(x, y)] = a[x] === b[y]
        ? 1 + lengths[index(x + 1, y + 1)]
        : Math.max(lengths[index(x + 1, y)], lengths[index(x, y + 1)]);
    }
  }
  let header = true;
  while (i < a.length || j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      header = true;
      continue;
    }
    if (header) output.push('@@ -' + (i + 1) + ' +' + (j + 1) + ' @@');
    header = false;
    if (j === b.length || (i < a.length && lengths[index(i + 1, j)] >= lengths[index(i, j + 1)])) {
      output.push('-' + render(a[i++]));
    } else {
      output.push('+' + render(b[j++]));
    }
  }
  return output.join('\n');
}
