import path from 'node:path';

// Match complete directives only. Never copy instruction text into a diagnostic.
const actions = [
  ['git push', /^(?:(?:(?:执行|运行)\s*|run )?git push|推送(?:代码)?(?:到远程仓库)?|push(?: code)?)$/],
  ['git commit', /^(?:(?:(?:执行|运行)\s*|run )?git commit|提交(?:代码)?|commit(?: code)?)$/],
  ['tests', /^(?:(?:运行|执行)(?:全部)?测试|run (?:all )?tests)$/],
];

const directives = [
  ['approval', /^(?:未经(?:用户)?(?:明确)?(?:确认|授权|批准)(?:不得|禁止|不允许)|未经允许不得)(.+)$/],
  ['approval', /^(?:ask for (?:approval|confirmation) before |require approval before )(.+)$/],
  ['approval', /^(.+?)前(?:必须|需要|需)(?:先)?(?:获得|取得|经过)?(?:用户)?(?:明确)?(?:确认|授权|批准)$/],
  ['approval', /^(?:do not|never) (.+?) without (?:explicit )?(?:approval|confirmation)$/],
  ['approval', /^(.+?)(?:必须|需要)(?:经过|获得|取得)(?:用户)?(?:明确)?(?:确认|授权|批准)$/],
  ['deny', /^(?:禁止|严禁|不得|不允许|不要|never |do not |must not )(.+)$/],
  ['auto', /^(?:(?:完成开发后|开发完成后)?自动|automatically )(.+)$/],
  ['require', /^(?:必须|务必|always |must )(.+)$/],
  ['allow', /^(?:允许|可以|may )(.+)$/],
];

function parseRule(line) {
  const text = line.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '').trim()
    .replace(/\*\*|`/g, '').replace(/[。.！!]$/, '').toLowerCase();
  for (const [policy, pattern] of directives) {
    const match = pattern.exec(text);
    if (!match) continue;
    const value = match[1].trim().replace(/^pushing\b/, 'push').replace(/^committing\b/, 'commit');
    const action = actions.find(([, regex]) => regex.test(value));
    if (action) return { action: action[0], policy };
  }
}

function rulesFor({ file, text }) {
  const rules = new Map();
  let fence;
  let comment = false;
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    if (!fence && (comment || line.includes('<!--'))) {
      if (line.includes('-->')) comment = line.lastIndexOf('<!--') > line.lastIndexOf('-->');
      else comment = true;
      continue;
    }
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (marker) {
      if (!fence) fence = marker[1];
      else if (marker[1].startsWith(fence) && !marker[2].trim()) fence = undefined;
      continue;
    }
    if (fence || /^(?: {4}|\t|\s*>)/.test(line)) continue;
    const rule = parseRule(line);
    if (!rule) continue;
    const { action, policy } = rule;
    if (!rules.has(action)) rules.set(action, new Map());
    const policies = rules.get(action);
    if (!policies.has(policy)) policies.set(policy, { file, line: index + 1 });
  }
  return rules;
}

function opposite(a, b) {
  if (a === b) return false;
  if (a === 'approval' || b === 'approval') return a === 'auto' || b === 'auto';
  return a === 'deny' || b === 'deny';
}

export function checkConflicts(instructions, add) {
  const scopes = new Map();
  for (const item of instructions) {
    if (path.posix.basename(item.file) === 'AGENTS.md') {
      scopes.set(path.posix.dirname(item.file), rulesFor(item));
    }
  }
  for (const [dir, rules] of scopes) {
    if (dir === '.') continue;
    for (const [action, policies] of rules) {
      let parent = path.posix.dirname(dir);
      while (!scopes.get(parent)?.has(action) && parent !== path.posix.dirname(parent)) {
        parent = path.posix.dirname(parent);
      }
      const inherited = scopes.get(parent)?.get(action);
      if (!inherited) continue;
      for (const [policy, location] of policies) {
        const conflict = [...inherited].find(([other]) => opposite(policy, other));
        if (!conflict) continue;
        const [other, related] = conflict;
        add('AD009', 'warn', location.file,
          'Potential conflict for ' + action + ' (' + policy + ' vs ' + other + ' at ' + related.file + ':' + related.line + ').',
          location.line, 'Review the parent rule and clarify whether the local exception is intentional.', related);
      }
    }
  }
}
