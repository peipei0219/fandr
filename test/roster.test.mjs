import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gas, fixture } from './gas.mjs';

const recipients = gas.parseRoster(fixture.values);
const labels = recipients.map((r) => r.label);

test('役職 → 大使 → 当セク・見学 の順に並ぶ', () => {
  assert.deepEqual(labels, [
    'Director：中村六花',
    'Chair：小林七海',
    'Secretary：加藤八雲',
    '日本：山田太郎',
    'フランス：佐藤花子',
    'UK：鈴木　一郎',
    'UK：高橋二葉',
    'インドネシア：田中三奈',
    'インドネシア：伊藤四季',
    'ケニア：渡辺五月',
    '当セク・見学',
  ]);
});

test('2人で担当する国は1人ずつ宛先になり、ローマ字も対応する', () => {
  const uk = recipients.filter((r) => r.group === 'UK');
  assert.deepEqual(uk.map((r) => r.romaji), ['Ichiro Suzuki', 'Futaba Takahashi']);
  assert.ok(uk.every((r) => r.kind === 'delegate'));
});

test('見出し行と空行は宛先にしない', () => {
  assert.ok(!labels.some((l) => l.includes('アルファベット') || l.includes('役職')));
  assert.equal(gas.parseRoster([[], ['', '', '', '', '', '']]).length, gas.EXTRA_RECIPIENTS.length);
});

test('空のメッセージは捨て、書かれたものだけ保存する', () => {
  const r = gas.normalizeSubmission({ messages: { '日本：山田太郎': ' ありがとう！ ', 'ケニア：渡辺五月': '   ' } }, recipients);
  assert.equal(r.ok, true);
  assert.deepEqual(r.rows, [['日本：山田太郎', 'ありがとう！']]);
});

test('名簿にない宛先や空の送信は受け付けない', () => {
  assert.equal(gas.normalizeSubmission({ messages: { '架空：誰か': 'x' } }, recipients).ok, false);
  assert.equal(gas.normalizeSubmission({ messages: {} }, recipients).ok, false);
  assert.equal(gas.normalizeSubmission(null, recipients).ok, false);
});

test('長すぎるメッセージは上限で切る', () => {
  const r = gas.normalizeSubmission({ messages: { '当セク・見学': 'あ'.repeat(gas.MAX_MESSAGE_LENGTH + 10) } }, recipients);
  assert.equal(r.rows[0][1].length, gas.MAX_MESSAGE_LENGTH);
});
