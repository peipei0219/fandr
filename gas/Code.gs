/**
 * FUNDR 受付用 Google Apps Script
 *
 * 名簿スプレッドシートに「拡張機能 → Apps Script」から貼り付けて、
 * ウェブアプリとしてデプロイする（手順は README を参照）。
 *
 *   GET  …/exec              → 名簿から作った宛先一覧を JSON で返す
 *   POST …/exec  {messages}  → 「回答」シートにメッセージを1件1行で追記する
 *
 * メニュー「FUNDR → 宛先別にまとめる」で、宛先ごとにメッセージを並べた
 * 「宛先別」シートを作れる（本人に渡すときに使う）。
 */

// ---- 設定 ----
var ROSTER_SHEET = 'シート1';     // 名簿のシート名
var RESPONSES_SHEET = '回答';     // メッセージを貯めるシート（なければ作る）
var SUMMARY_SHEET = '宛先別';     // 宛先別にまとめたシート（なければ作る）
var EXTRA_RECIPIENTS = ['当セク・見学']; // 名簿にない宛先（フォームの最後に出る）
var MAX_MESSAGE_LENGTH = 5000;

/**
 * 名簿の値（2次元配列）から宛先一覧を作る。
 *
 * 名簿の形:
 *   A,B 列 = 名前（大使が2人ならB列にも）  C,D 列 = ローマ字
 *   E 列   = 役職（Director, Chair など）  F 列   = 担当国
 * F 列があれば大使、E 列があれば役職として扱う。見出し行（A 列が空）は飛ばす。
 * 並び順はフォームに合わせて「役職 → 大使 → その他」。
 */
function parseRoster(values) {
  var staff = [];
  var delegates = [];
  var clean = function (v) {
    return String(v == null ? '' : v).replace(/^[\s\u3000]+|[\s\u3000]+$/g, '');
  };
  (values || []).forEach(function (row) {
    var nameA = clean(row[0]);
    var nameB = clean(row[1]);
    var romaA = clean(row[2]);
    var romaB = clean(row[3]);
    var role = clean(row[4]);
    var country = clean(row[5]);
    if (country) {
      if (nameA) delegates.push(recipient('delegate', country, nameA, romaA));
      if (nameB) delegates.push(recipient('delegate', country, nameB, romaB));
    } else if (role && nameA) {
      staff.push(recipient('staff', role, nameA, romaA));
    }
  });
  var extras = EXTRA_RECIPIENTS.map(function (label) {
    return { kind: 'extra', group: '', name: label, romaji: '', label: label };
  });
  return staff.concat(delegates, extras);
}

function recipient(kind, group, name, romaji) {
  return { kind: kind, group: group, name: name, romaji: romaji, label: group + '：' + name };
}

/**
 * 送られてきたメッセージを検証して、保存する行にする。
 * 宛先は名簿にあるものだけ受け付け、空のメッセージは捨てる。
 */
function normalizeSubmission(body, recipients) {
  var labels = {};
  recipients.forEach(function (r) { labels[r.label] = true; });
  var messages = body && body.messages;
  if (!messages || typeof messages !== 'object') {
    return { ok: false, error: 'メッセージが読み取れませんでした。' };
  }
  var rows = [];
  var unknown = [];
  Object.keys(messages).forEach(function (label) {
    var text = String(messages[label] == null ? '' : messages[label]).replace(/\r\n/g, '\n').trim();
    if (!text) return;
    if (!labels[label]) { unknown.push(label); return; }
    rows.push([label, text.slice(0, MAX_MESSAGE_LENGTH)]);
  });
  if (unknown.length) {
    return { ok: false, error: '名簿にない宛先があります: ' + unknown.join('、') + '。ページを再読み込みしてから送ってください。' };
  }
  if (!rows.length) return { ok: false, error: 'メッセージが1件も書かれていません。' };
  return { ok: true, rows: rows };
}

// ---- ウェブアプリ ----

function doGet() {
  return json({ ok: true, recipients: loadRecipients() });
}

function doPost(e) {
  var body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return json({ ok: false, error: '送信内容が読み取れませんでした。' });
  }
  var result = normalizeSubmission(body, loadRecipients());
  if (!result.ok) return json(result);

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sheet = responsesSheet();
    var now = new Date();
    var id = Utilities.getUuid().slice(0, 8);
    var rows = result.rows.map(function (r) { return [now, id, r[0], r[1]]; });
    sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, 4).setValues(rows);
  } finally {
    lock.releaseLock();
  }
  return json({ ok: true, count: result.rows.length });
}

function loadRecipients() {
  var sheet = SpreadsheetApp.getActive().getSheetByName(ROSTER_SHEET);
  if (!sheet) throw new Error('名簿のシート「' + ROSTER_SHEET + '」が見つかりません。');
  return parseRoster(sheet.getDataRange().getValues());
}

function responsesSheet() {
  var ss = SpreadsheetApp.getActive();
  var sheet = ss.getSheetByName(RESPONSES_SHEET);
  if (!sheet) {
    sheet = ss.insertSheet(RESPONSES_SHEET);
    sheet.appendRow(['タイムスタンプ', '送信ID', '宛先', 'メッセージ']);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// ---- 宛先別のまとめ ----

function onOpen() {
  SpreadsheetApp.getUi().createMenu('FUNDR').addItem('宛先別にまとめる', 'buildSummary').addToUi();
}

/** 「回答」シートを宛先ごとにまとめ、「宛先別」シートを作り直す。 */
function buildSummary() {
  var ss = SpreadsheetApp.getActive();
  var src = ss.getSheetByName(RESPONSES_SHEET);
  var data = src ? src.getDataRange().getValues().slice(1) : [];
  var byLabel = {};
  data.forEach(function (row) {
    var label = row[2];
    if (!label) return;
    (byLabel[label] = byLabel[label] || []).push(row[3]);
  });
  var rows = loadRecipients().map(function (r) {
    var list = byLabel[r.label] || [];
    return [r.label, list.length, list.join('\n\n――――――――\n\n')];
  });
  var sheet = ss.getSheetByName(SUMMARY_SHEET) || ss.insertSheet(SUMMARY_SHEET);
  sheet.clear();
  sheet.getRange(1, 1, 1, 3).setValues([['宛先', '件数', 'メッセージ']]);
  if (rows.length) sheet.getRange(2, 1, rows.length, 3).setValues(rows);
  sheet.setFrozenRows(1);
  sheet.setColumnWidth(3, 600);
  sheet.getRange(2, 3, Math.max(rows.length, 1), 1).setWrap(true).setVerticalAlignment('top');
}
