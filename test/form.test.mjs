import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gas, loadGas, fixture } from './gas.mjs';
import { createMocks } from './mock-apps-script.mjs';

const labels = gas.parseRoster(fixture.values).map((r) => r.label);

test('フォームの同期計画: 足りない宛先を足し、名簿にない質問は消さずに知らせる', () => {
  const plan = gas.planFormSync(['日本：山田太郎', '退会：誰か'], ['日本：山田太郎', 'UK：高橋二葉']);
  assert.deepEqual(plan.add, ['UK：高橋二葉']);
  assert.deepEqual(plan.orphaned, ['退会：誰か']);
  assert.deepEqual(plan.order, ['日本：山田太郎', 'UK：高橋二葉']);
});

test('宛先別のまとめ: 名簿の順に並び、空の回答は数えず、名簿外の宛先も落とさない', () => {
  const recipients = gas.parseRoster(fixture.values);
  const rows = gas.groupByRecipient([
    ['日本：山田太郎', 'ありがとう'],
    ['日本：山田太郎', 'また会おう'],
    ['UK：高橋二葉', '  '],
    ['退会：誰か', '元気で'],
  ], recipients);
  assert.equal(rows.length, recipients.length + 1);
  const japan = rows.find((r) => r[0] === '日本：山田太郎');
  assert.equal(japan[1], 2);
  assert.match(japan[2], /ありがとう[\s\S]*また会おう/);
  assert.equal(rows.find((r) => r[0] === 'UK：高橋二葉')[1], 0);
  assert.deepEqual(rows.at(-1).slice(0, 2), ['退会：誰か', 1]);
});

test('「フォームを作る」で名簿の全員分の任意の記述欄ができ、回答先がこのスプレッドシートになる', () => {
  const m = createMocks({ rosterValues: fixture.values, promptText: 'テスト会議FUNDR' });
  const g = loadGas(m.globals);
  g.createFundrForm();
  const form = Object.values(m.forms)[0];
  assert.equal(form.title, 'テスト会議FUNDR');
  assert.deepEqual(form.items.map((i) => i.title), labels);
  assert.ok(form.items.every((i) => i.type === 'PARAGRAPH_TEXT' && i.required === false));
  assert.deepEqual(form.settings.destination, ['SPREADSHEET', 'SS_ID']);
  assert.equal(form.settings.collectEmail, false);
  assert.equal(form.settings.published, true);
  assert.equal(m.props.FUNDR_FORM_ID, form.id);
  assert.deepEqual(m.log.moved, [form.id, 'FOLDER']);
  assert.match(m.log.alerts.at(-1).msg, /viewform/);
});

test('タイトルを空欄にすると FUNDR になる', () => {
  const m = createMocks({ rosterValues: fixture.values, promptText: '  ' });
  loadGas(m.globals).createFundrForm();
  assert.equal(Object.values(m.forms)[0].title, 'FUNDR');
});

test('作成済みのときは確認し、いいえなら新しく作らない', () => {
  const m = createMocks({ rosterValues: fixture.values, alertAnswers: ['OK', 'NO'] });
  const g = loadGas(m.globals);
  g.createFundrForm();
  g.createFundrForm();
  assert.equal(Object.keys(m.forms).length, 1);
  assert.equal(m.log.alerts.at(-1).title, 'フォームはもうあります');
});

test('「フォームを名簿に合わせる」で新しい人が名簿の位置に入り、既存の質問は残る', () => {
  const m = createMocks({ rosterValues: fixture.values });
  const g = loadGas(m.globals);
  g.createFundrForm();
  const form = Object.values(m.forms)[0];
  // 名簿に1人追加し、1人削除する
  const roster = m.sheets['シート1'].data;
  roster.splice(2, 1); // 佐藤花子（フランス）を削除
  roster.splice(2, 0, ['新井新', '', 'Arata Arai', '', '', 'ブラジル']);
  g.syncFundrForm();
  const titles = form.items.map((i) => i.title);
  const expected = g.parseRoster(roster).map((r) => r.label);
  assert.deepEqual(titles.slice(0, expected.length), expected);
  assert.deepEqual(titles.slice(expected.length), ['フランス：佐藤花子']);
  assert.match(m.log.alerts.at(-1).msg, /ブラジル：新井新[\s\S]*フランス：佐藤花子/);
});

test('「宛先別にまとめる」でフォームの回答が宛先ごとのシートになる', () => {
  const m = createMocks({ rosterValues: fixture.values });
  const g = loadGas(m.globals);
  g.createFundrForm();
  const form = Object.values(m.forms)[0];
  form.responses.push({ '日本：山田太郎': 'お疲れさま', 'Chair：小林七海': '議長ありがとう' });
  form.responses.push({ '日本：山田太郎': 'またね' });
  g.buildSummary();
  const sheet = m.sheets['宛先別'].data;
  assert.deepEqual(sheet[0], ['宛先', '件数', 'メッセージ']);
  const japan = sheet.find((r) => r[0] === '日本：山田太郎');
  assert.equal(japan[1], 2);
  assert.equal(sheet.find((r) => r[0] === 'Chair：小林七海')[1], 1);
});

test('メニューに3つの操作が出る', () => {
  const m = createMocks({ rosterValues: fixture.values });
  loadGas(m.globals).onOpen();
  assert.equal(m.log.menu.name, 'FUNDR');
  assert.deepEqual(m.log.menu.items.map((i) => i[1]), ['createFundrForm', 'syncFundrForm', 'buildSummary']);
});
