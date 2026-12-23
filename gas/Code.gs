/**
 * FUNDR を名簿スプレッドシートから作る Google Apps Script
 *
 * 使い方（くわしくは README）:
 *   1. 名簿スプレッドシートで「拡張機能 → Apps Script」を開き、このファイルの中身を貼って保存する。
 *   2. スプレッドシートを再読み込みすると、メニューに「FUNDR」が出る。
 *   3. 「FUNDR → フォームを作る」で、名簿の全員分の記述欄が並んだ Google フォームができる。
 *      回答は同じスプレッドシートの新しいシート（フォームの回答）に入る。
 *   4. 名簿を直したら「FUNDR → フォームを名簿に合わせる」で宛先を追加・並べ替えできる。
 *   5. 会議のあと「FUNDR → 宛先別にまとめる」で、本人に渡す用の「宛先別」シートができる。
 *
 * ウェブサイト版（site/）を使う場合は、このスクリプトをウェブアプリとしてデプロイする
 *（doGet / doPost が宛先一覧の配信とメッセージの保存を受け持つ）。
 */

// ---- 設定 ----
var ROSTER_SHEET = 'シート1';            // 名簿のシート名
var EXTRA_RECIPIENTS = ['当セク・見学'];  // 名簿にない宛先（フォームの最後に出る）
var DEFAULT_FORM_TITLE = 'FUNDR';         // 「フォームを作る」で最初に表示するタイトル
var FORM_DESCRIPTION = '';                // フォームの説明文（空ならなし）
var RESPONSES_SHEET = '回答';            // ウェブサイト版のメッセージを貯めるシート
var SUMMARY_SHEET = '宛先別';            // 宛先別にまとめたシート
var MAX_MESSAGE_LENGTH = 5000;
var FORM_ID_KEY = 'FUNDR_FORM_ID';        // 作ったフォームの ID を覚えておくキー

// =====================================================================
// 名簿の読み取り（Node のテストからも使う純粋な関数）
// =====================================================================

/**
 * 名簿の値（2次元配列）から宛先一覧を作る。
 *
 * 名簿の形:
 *   A,B 列 = 名前（大使が2人ならB列にも）  C,D 列 = ローマ字
 *   E 列   = 役職（Director, Chair など）  F 列   = 担当国
 * F 列があれば大使、E 列があれば役職として扱う。見出し行（A 列が空）は飛ばす。
 * 並び順は以前の FUNDR フォームに合わせて「役職 → 大使 → その他」。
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
 * フォームの今の質問（タイトルの並び）を名簿に合わせる計画を立てる。
 * 回答を消さないよう、名簿にない質問は削除せず「名簿にない」として返すだけにする。
 *   add:      新しく足す宛先
 *   order:    名簿どおりの並び（足したあとに並べ替える順）
 *   orphaned: フォームにはあるが名簿にない質問
 */
function planFormSync(existingTitles, labels) {
  var existing = {};
  existingTitles.forEach(function (t) { existing[t] = true; });
  var wanted = {};
  labels.forEach(function (l) { wanted[l] = true; });
  return {
    add: labels.filter(function (l) { return !existing[l]; }),
    order: labels.slice(),
    orphaned: existingTitles.filter(function (t) { return !wanted[t]; }),
  };
}

/**
 * 回答（宛先とメッセージの組）を宛先ごとにまとめ、名簿の順に並べる。
 * entries: [[宛先, メッセージ], ...]
 */
function groupByRecipient(entries, recipients) {
  var byLabel = {};
  entries.forEach(function (e) {
    var label = e[0];
    var text = String(e[1] == null ? '' : e[1]).trim();
    if (!label || !text) return;
    (byLabel[label] = byLabel[label] || []).push(text);
  });
  var rows = recipients.map(function (r) {
    var list = byLabel[r.label] || [];
    delete byLabel[r.label];
    return [r.label, list.length, list.join('\n\n――――――――\n\n')];
  });
  // 名簿から外れた人宛ての回答も落とさず最後に出す
  Object.keys(byLabel).forEach(function (label) {
    rows.push([label, byLabel[label].length, byLabel[label].join('\n\n――――――――\n\n')]);
  });
  return rows;
}

/**
 * ウェブサイト版から送られてきたメッセージを検証して、保存する行にする。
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

// =====================================================================
// メニュー
// =====================================================================

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('FUNDR')
    .addItem('フォームを作る', 'createFundrForm')
    .addItem('フォームを名簿に合わせる', 'syncFundrForm')
    .addSeparator()
    .addItem('宛先別にまとめる', 'buildSummary')
    .addToUi();
}

function loadRecipients() {
  var sheet = SpreadsheetApp.getActive().getSheetByName(ROSTER_SHEET);
  if (!sheet) throw new Error('名簿のシート「' + ROSTER_SHEET + '」が見つかりません。Code.gs の ROSTER_SHEET を直してください。');
  return parseRoster(sheet.getDataRange().getValues());
}

// =====================================================================
// Google フォーム
// =====================================================================

/** 名簿の全員分の記述欄が並んだ FUNDR フォームを新しく作る。 */
function createFundrForm() {
  var ui = SpreadsheetApp.getUi();
  var props = PropertiesService.getDocumentProperties();
  var existing = openSavedForm();
  if (existing) {
    var again = ui.alert(
      'フォームはもうあります',
      '作成済みのフォーム「' + existing.getTitle() + '」があります。\n' + existing.getPublishedUrl() +
        '\n\n名簿を直しただけなら「フォームを名簿に合わせる」を使ってください。\nそれでも新しいフォームを作りますか？',
      ui.ButtonSet.YES_NO
    );
    if (again !== ui.Button.YES) return;
  }

  var answer = ui.prompt('フォームのタイトル', '例: 名古屋後期会議FUNDR（空欄なら「' + DEFAULT_FORM_TITLE + '」）', ui.ButtonSet.OK_CANCEL);
  if (answer.getSelectedButton() !== ui.Button.OK) return;
  var title = answer.getResponseText().trim() || DEFAULT_FORM_TITLE;

  var recipients = loadRecipients();
  var ss = SpreadsheetApp.getActive();
  var form = FormApp.create(title);
  if (FORM_DESCRIPTION) form.setDescription(FORM_DESCRIPTION);
  form.setCollectEmail(false);
  form.setAllowResponseEdits(false);
  form.setShowLinkToRespondAgain(true);
  form.setConfirmationMessage('回答を記録しました。');

  recipients.forEach(function (r) {
    form.addParagraphTextItem().setTitle(r.label).setRequired(false);
  });

  // 回答は名簿と同じスプレッドシートに入れる
  form.setDestination(FormApp.DestinationType.SPREADSHEET, ss.getId());
  publish(form);
  moveNextToSpreadsheet(form, ss);
  props.setProperty(FORM_ID_KEY, form.getId());

  ui.alert(
    'フォームを作りました',
    '「' + title + '」に ' + recipients.length + ' 人分の記述欄を並べました。\n\n' +
      '回答用のURL（参加者に送る）:\n' + form.getPublishedUrl() + '\n\n' +
      '編集用のURL:\n' + form.getEditUrl() + '\n\n' +
      '回答はこのスプレッドシートの新しいシートに入ります。',
    ui.ButtonSet.OK
  );
}

/** 名簿を直したあとに、足りない宛先を追加して名簿の順に並べ直す。 */
function syncFundrForm() {
  var ui = SpreadsheetApp.getUi();
  var form = openSavedForm();
  if (!form) {
    ui.alert('フォームが見つかりません', '先に「フォームを作る」を実行してください。', ui.ButtonSet.OK);
    return;
  }
  var labels = loadRecipients().map(function (r) { return r.label; });
  var items = form.getItems(FormApp.ItemType.PARAGRAPH_TEXT);
  var plan = planFormSync(items.map(function (it) { return it.getTitle(); }), labels);

  plan.add.forEach(function (label) {
    form.addParagraphTextItem().setTitle(label).setRequired(false);
  });
  // 名簿の順に並べる（名簿にない質問はその後ろに残る）
  var byTitle = {};
  form.getItems(FormApp.ItemType.PARAGRAPH_TEXT).forEach(function (it) { byTitle[it.getTitle()] = it; });
  plan.order.forEach(function (label, i) {
    var item = byTitle[label];
    if (item && item.getIndex() !== i) form.moveItem(item, i);
  });

  var msg = '追加した宛先: ' + (plan.add.length ? plan.add.join('、') : 'なし');
  if (plan.orphaned.length) {
    msg += '\n\n名簿にない質問（回答を消さないよう残しています。不要ならフォームの編集画面で削除してください）:\n' + plan.orphaned.join('、');
  }
  ui.alert('フォームを名簿に合わせました', msg, ui.ButtonSet.OK);
}

function openSavedForm() {
  var id = PropertiesService.getDocumentProperties().getProperty(FORM_ID_KEY);
  if (!id) return null;
  try {
    return FormApp.openById(id);
  } catch (e) {
    return null; // 削除された・権限がない
  }
}

function publish(form) {
  // 2025年以降、スクリプトで作ったフォームは未公開のことがあるので明示的に公開する
  if (typeof form.setPublished === 'function') form.setPublished(true);
  form.setAcceptingResponses(true);
}

function moveNextToSpreadsheet(form, ss) {
  try {
    var parents = DriveApp.getFileById(ss.getId()).getParents();
    if (parents.hasNext()) DriveApp.getFileById(form.getId()).moveTo(parents.next());
  } catch (e) {
    // 移動できなくてもフォームは使えるので続ける（マイドライブ直下に残る）
  }
}

// =====================================================================
// 宛先別のまとめ
// =====================================================================

/** フォームの回答（とウェブサイト版の「回答」シート）を宛先ごとにまとめ、「宛先別」シートを作り直す。 */
function buildSummary() {
  var ss = SpreadsheetApp.getActive();
  var entries = [];

  var form = openSavedForm();
  if (form) {
    form.getResponses().forEach(function (resp) {
      resp.getItemResponses().forEach(function (ir) {
        entries.push([ir.getItem().getTitle(), ir.getResponse()]);
      });
    });
  }
  var web = ss.getSheetByName(RESPONSES_SHEET);
  if (web) {
    web.getDataRange().getValues().slice(1).forEach(function (row) {
      entries.push([row[2], row[3]]);
    });
  }

  var rows = groupByRecipient(entries, loadRecipients());
  var sheet = ss.getSheetByName(SUMMARY_SHEET) || ss.insertSheet(SUMMARY_SHEET);
  sheet.clear();
  sheet.getRange(1, 1, 1, 3).setValues([['宛先', '件数', 'メッセージ']]);
  if (rows.length) sheet.getRange(2, 1, rows.length, 3).setValues(rows);
  sheet.setFrozenRows(1);
  sheet.setColumnWidth(1, 220);
  sheet.setColumnWidth(3, 600);
  sheet.getRange(2, 3, Math.max(rows.length, 1), 1).setWrap(true).setVerticalAlignment('top');
  ss.setActiveSheet(sheet);
}

// =====================================================================
// ウェブサイト版（site/）用のウェブアプリ
// =====================================================================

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
