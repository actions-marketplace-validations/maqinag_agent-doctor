import test from 'node:test';
import assert from 'node:assert/strict';
import { checkWorkspace } from '../src/index.js';
import { cli, fixture } from './helpers.js';

test('AD009 reports both locations for nested English and Chinese rules', t => {
  const { root } = fixture(t, {
    'AGENTS.md': '# Rules\n- 未经用户确认不得推送代码。\nNever run tests.',
    'my app/AGENTS.md': '# Local\n\n- Automatically git push.\n必须运行全部测试。',
  });
  assert.deepEqual(checkWorkspace(root).findings, []);
  const args = ['check', root, '--nested', '--strict', '--no-color'];
  const text = cli(1, ...args);
  assert.match(text, /my app\/AGENTS\.md\s+warn AD009 \(line 3\).*git push .*auto vs approval at AGENTS\.md:2/);
  assert.match(text, /AD009 \(line 4\).*tests .*require vs deny at AGENTS\.md:3/);
  const { findings } = JSON.parse(cli(1, ...args, '--format=json'));
  assert.deepEqual(findings.map(({ ruleId, file, line, related }) => [ruleId, file, line, related]), [
    ['AD009', 'my app/AGENTS.md', 3, { file: 'AGENTS.md', line: 2 }],
    ['AD009', 'my app/AGENTS.md', 4, { file: 'AGENTS.md', line: 3 }],
  ]);
  const { results } = JSON.parse(cli(1, ...args, '--format=sarif')).runs[0];
  const location = (uri, startLine) => ({ physicalLocation: { artifactLocation: { uri }, region: { startLine } } });
  assert.equal(results.length, 2);
  for (const [i, result] of results.entries()) {
    assert.equal(result.ruleId, 'AD009');
    assert.deepEqual(result.locations, [location('my%20app/AGENTS.md', i + 3)]);
    assert.deepEqual(result.relatedLocations, [{ id: 1, ...location('AGENTS.md', i + 2) }]);
  }
});

test('AD009 skips fenced and commented rules and inherits the nearest rule per action', t => {
  const { root } = fixture(t, {
    'AGENTS.md': 'Never commit.\nAlways run tests.\nNever push.',
    'app/AGENTS.md': 'May commit.\n~~~md\n禁止运行测试。\n~~~',
    'app/src/AGENTS.md': '```md\n允许推送代码。\n```\n<!--\nNever run tests.\n-->\n必须提交代码。\n禁止运行测试。',
  });
  const { findings } = checkWorkspace(root, { nested: true });
  assert.deepEqual(findings.map(f => [f.ruleId, f.file, f.line, f.related]), [
    ['AD009', 'app/AGENTS.md', 1, { file: 'AGENTS.md', line: 1 }],
    ['AD009', 'app/src/AGENTS.md', 8, { file: 'AGENTS.md', line: 2 }],
  ]);
});
