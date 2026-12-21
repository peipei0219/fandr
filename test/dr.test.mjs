import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { load, dump, CORE_SCHEMA } from 'js-yaml';
import { renderSheet, toPlainText, symbolOf, inline } from '../src/lib/render.js';
import { validateDr, compact } from '../src/lib/validate.js';
import { extractYaml, parseSubmission, nextNumber, toStoredYaml, todayInTokyo } from '../scripts/ingest.mjs';
import { loadDrs } from '../scripts/build.mjs';

const sample = {
  title: 'Test',
  committee: 'GA3',
  agenda: 'Testing',
  language: 'en',
  author: 'Tester',
  preambular: [{ phrase: 'Recalling,', text: 'everything' }],
  operative: [{ phrase: 'Requests', text: 'that:', sub: [{ text: 'a;', sub: [{ text: 'b.' }] }] }],
};

test('公開済みのDRはすべて検証を通る', async () => {
  const { drs, problems } = await loadDrs();
  assert.deepEqual(problems, []);
  assert.ok(drs.length > 0);
});

test('必須項目と主文がないとエラーになる', () => {
  const r = validateDr({ language: 'en' });
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes('タイトル')));
  assert.ok(r.errors.some((e) => e.includes('主文')));
});

test('不明な項目と3段目のサブ条項は拒否する', () => {
  const r = validateDr({ ...sample, extra: 1, operative: [{ text: 'x', sub: [{ text: 'y', sub: [{ text: 'z', sub: [{ text: 'w' }] }] }] }] });
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes('extra')));
  assert.ok(r.errors.some((e) => e.includes('2段階')));
});

test('投稿時に no や date は受け付けない', () => {
  assert.equal(validateDr({ ...sample, no: 99 }).ok, false);
  assert.equal(validateDr({ ...sample, no: 99, date: '2026-01-01' }, { stored: true }).ok, true);
});

test('提出国はカンマ・読点区切りの文字列でも受け付ける', () => {
  const r = validateDr({ ...sample, sponsors: '日本、ケニア, Chile' });
  assert.deepEqual(r.value.sponsors, ['日本', 'ケニア', 'Chile']);
});

test('紙面はHTMLをエスケープし、句読点を強調の外に出す', () => {
  const html = renderSheet({ ...sample, title: '<script>x</script>' });
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('<em class="phrase">Recalling</em>,'));
  assert.ok(html.includes('(a)') && html.includes('(i)'));
  assert.equal(inline('*Treaty* & <b>'), '<em>Treaty</em> &amp; &lt;b&gt;');
});

test('日本語のDRは本文のあとに決まり文句を置く', () => {
  const html = renderSheet({ ...sample, language: 'ja', operative: [{ text: '全加盟国に', phrase: '要請する。' }] });
  assert.ok(html.includes('全加盟国に<u class="phrase">要請する</u>。'));
  assert.ok(toPlainText({ ...sample, language: 'ja', operative: [{ text: '全加盟国に', phrase: '要請する。' }] }).includes('1. 全加盟国に要請する。'));
});

test('文書番号は年と通し番号から作る', () => {
  assert.equal(symbolOf({ no: 12, date: '2026-05-01' }), 'FDR/2026/12');
  assert.equal(symbolOf({}), 'FDR/—/DRAFT');
});

test('Issueフォームの本文からYAMLを取り出して検証できる', () => {
  const yaml = dump(compact(validateDr(sample).value));
  const body = `### DR本文\n\n\`\`\`yaml\n${yaml}\n\`\`\`\n\n### 確認\n\n- [X] 自分で書いたDRです`;
  assert.equal(extractYaml(body).trim(), yaml.trim());
  const r = parseSubmission(body);
  assert.equal(r.ok, true, r.errors.join('\n'));
  assert.equal(r.value.operative[0].sub[0].sub[0].text, 'b.');
});

test('空や壊れたYAMLの投稿はエラーメッセージを返す', () => {
  assert.equal(parseSubmission('### DR本文\n\n_No response_').ok, false);
  assert.equal(parseSubmission('### DR本文\n\n```yaml\ntitle: [unclosed\n```').ok, false);
});

test('取り込み時は次の番号を振り、保存形式でも検証を通る', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'fandr-'));
  await writeFile(path.join(dir, '0001.yaml'), 'no: 1\n');
  await writeFile(path.join(dir, '0007.yaml'), 'no: 7\n');
  assert.equal(await nextNumber(dir), 8);
  const stored = toStoredYaml(validateDr(sample).value, { no: 8, date: todayInTokyo(), issue: 3 });
  const r = validateDr(load(stored, { schema: CORE_SCHEMA }), { stored: true });
  assert.equal(r.ok, true, r.errors.join('\n'));
  assert.match(stored, /^no: 8\ndate: '?\d{4}-\d{2}-\d{2}'?\n/);
});
