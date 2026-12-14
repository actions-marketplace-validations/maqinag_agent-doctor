// Small recursive-descent reader for Codex config. Never evaluate config as JS.
export function parseToml(input) {
  const text = input.replace(/\r\n/g, '\n');
  const root = Object.create(null);
  const declared = new Set();
  let pos = 0;
  let table = root;

  function fail() {
    throw new SyntaxError('Invalid TOML');
  }
  function take(regex) {
    regex.lastIndex = pos;
    const value = regex.exec(text)?.[0];
    if (value) pos += value.length;
    return value;
  }
  function space() {
    take(/[ \t]+/y);
  }
  function trivia() {
    take(/(?:[ \t\n]+|#[^\n]*)+/y);
  }
  function string() {
    const raw = take(/"""(?:\\[\s\S]|(?!""")[^\\])*"""|'''[\s\S]*?'''|"(?:\\[^\n]|[^"\\\n])*"|'[^'\n]*'/y);
    if (!raw) fail();
    const size = raw.startsWith(raw[0].repeat(3)) ? 3 : 1;
    const body = raw.slice(size, -size).replace(/^\n/, '');
    if (raw[0] === "'") return body;
    return body.replace(/\\(U[\da-fA-F]{8}|u[\da-fA-F]{4}|\n\s*|.)/g, (_, code) => {
      if (code.startsWith('\n')) return '';
      if (code.length > 1) return String.fromCodePoint(parseInt(code.slice(1), 16));
      if (!'btnfr"\\'.includes(code)) fail();
      return JSON.parse('"\\' + code + '"');
    });
  }
  function keys() {
    const result = [];
    do {
      space();
      result.push(take(/[A-Za-z0-9_-]+/y) ?? string());
      space();
    } while (take(/\./y));
    return result;
  }
  function descend(parent, parts) {
    for (const part of parts) {
      parent = parent[part] ??= Object.create(null);
      if (Array.isArray(parent)) parent = parent.at(-1);
      if (!parent || typeof parent !== 'object') fail();
    }
    return parent;
  }
  function assignment(parent) {
    const parts = keys();
    const key = parts.pop();
    const obj = descend(parent, parts);
    if (Object.hasOwn(obj, key) || !take(/=/y)) fail();
    space();
    obj[key] = value();
  }
  function value() {
    if (take(/\[/y)) {
      const items = [];
      trivia();
      while (!take(/\]/y)) {
        items.push(value());
        trivia();
        if (take(/\]/y)) break;
        if (!take(/,/y)) fail();
        trivia();
      }
      return items;
    }
    if (take(/\{/y)) {
      const obj = Object.create(null);
      space();
      if (take(/\}/y)) return obj;
      do {
        assignment(obj);
        space();
      } while (take(/,/y));
      if (!take(/\}/y)) fail();
      return obj;
    }
    const literal = take(/true|false|0x[\da-fA-F_]+|0o[0-7_]+|0b[01_]+|\d{4}-\d\d-\d\d(?:[Tt ][\d:.+-]+[Zz]?)?|\d\d:\d\d:\d\d(?:\.\d+)?|[+-]?(?:inf|nan|(?:0|[1-9](?:_?\d)*)(?:\.\d(?:_?\d)*)?(?:[eE][+-]?\d(?:_?\d)*)?)/y);
    if (literal) return literal === 'true' || (literal !== 'false' && Number(literal));
    return string();
  }

  trivia();
  while (pos < text.length) {
    if (take(/\[/y)) {
      const array = take(/\[/y);
      const parts = keys();
      if (!take(array ? /\]\]/y : /\]/y)) fail();
      if (array) {
        const key = parts.pop();
        const entries = descend(root, parts)[key] ??= [];
        table = Object.create(null);
        entries.push(table);
      } else {
        table = descend(root, parts);
        if (declared.has(table)) fail();
        declared.add(table);
      }
    } else {
      assignment(table);
    }
    space();
    take(/#[^\n]*/y);
    if (pos < text.length && !take(/\n/y)) fail();
    trivia();
  }
  return root;
}
