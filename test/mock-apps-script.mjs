// テスト用の Apps Script（SpreadsheetApp / FormApp など）の最小限の偽物。
// Code.gs が使うメソッドだけを用意し、呼ばれた内容を記録する。

export function createMocks({ rosterValues, promptText = '', alertAnswers = [] }) {
  const log = { alerts: [], sheets: {} };
  const props = {};

  const ui = {
    Button: { OK: 'OK', YES: 'YES', NO: 'NO', CANCEL: 'CANCEL' },
    ButtonSet: { OK: 'OK', YES_NO: 'YES_NO', OK_CANCEL: 'OK_CANCEL' },
    alert: (title, msg) => { log.alerts.push({ title, msg }); return alertAnswers.shift() || 'OK'; },
    prompt: () => ({ getSelectedButton: () => 'OK', getResponseText: () => promptText }),
    createMenu: (name) => {
      const menu = { items: [], addItem: (l, f) => { menu.items.push([l, f]); return menu; }, addSeparator: () => menu, addToUi: () => { log.menu = { name, items: menu.items }; } };
      return menu;
    },
  };

  function makeSheet(name, values = []) {
    const data = values.map((r) => r.slice());
    const sheet = {
      name, data,
      getDataRange: () => ({ getValues: () => data.map((r) => r.slice()) }),
      clear: () => { data.length = 0; },
      getRange: (row, col, nRows = 1, nCols = 1) => ({
        setValues: (vals) => {
          if (vals.length !== nRows || vals.some((r) => r.length !== nCols)) throw new Error('setValues: 範囲と値の大きさが合いません');
          vals.forEach((r, i) => { data[row - 1 + i] = data[row - 1 + i] || []; r.forEach((v, j) => { data[row - 1 + i][col - 1 + j] = v; }); });
        },
        setWrap: () => ({ setVerticalAlignment: () => {} }),
      }),
      getLastRow: () => data.length,
      appendRow: (r) => data.push(r),
      setFrozenRows: () => {},
      setColumnWidth: () => {},
    };
    log.sheets[name] = sheet;
    return sheet;
  }

  const sheets = { 'シート1': makeSheet('シート1', rosterValues) };
  const ss = {
    getId: () => 'SS_ID',
    getSheetByName: (n) => sheets[n] || null,
    insertSheet: (n) => (sheets[n] = makeSheet(n)),
    setActiveSheet: () => {},
  };

  const forms = {};
  let formSeq = 0;
  function makeForm(title) {
    const id = `FORM_${++formSeq}`;
    const items = [];
    const responses = [];
    const form = {
      id, title, items, responses, settings: {},
      getId: () => id,
      getTitle: () => title,
      setDescription: (d) => { form.settings.description = d; return form; },
      setCollectEmail: (v) => { form.settings.collectEmail = v; return form; },
      setAllowResponseEdits: (v) => { form.settings.allowEdits = v; return form; },
      setShowLinkToRespondAgain: (v) => { form.settings.respondAgain = v; return form; },
      setConfirmationMessage: (v) => { form.settings.confirmation = v; return form; },
      setDestination: (type, ssId) => { form.settings.destination = [type, ssId]; return form; },
      setPublished: (v) => { form.settings.published = v; return form; },
      setAcceptingResponses: (v) => { form.settings.accepting = v; return form; },
      getPublishedUrl: () => `https://forms.example/${id}/viewform`,
      getEditUrl: () => `https://forms.example/${id}/edit`,
      addParagraphTextItem: () => {
        const item = { type: 'PARAGRAPH_TEXT', title: '', required: null };
        item.setTitle = (t) => { item.title = t; return item; };
        item.setRequired = (r) => { item.required = r; return item; };
        item.getTitle = () => item.title;
        item.getIndex = () => items.indexOf(item);
        items.push(item);
        return item;
      },
      getItems: (type) => items.filter((it) => !type || it.type === type),
      moveItem: (item, to) => { items.splice(items.indexOf(item), 1); items.splice(to, 0, item); },
      getResponses: () => responses.map((answers) => ({
        getItemResponses: () => Object.entries(answers).map(([t, r]) => ({
          getItem: () => items.find((it) => it.title === t) || { getTitle: () => t },
          getResponse: () => r,
        })),
      })),
    };
    forms[id] = form;
    return form;
  }

  const globals = {
    SpreadsheetApp: { getActive: () => ss, getUi: () => ui },
    FormApp: {
      create: makeForm,
      openById: (id) => { if (!forms[id]) throw new Error('not found'); return forms[id]; },
      ItemType: { PARAGRAPH_TEXT: 'PARAGRAPH_TEXT' },
      DestinationType: { SPREADSHEET: 'SPREADSHEET' },
    },
    PropertiesService: {
      getDocumentProperties: () => ({ getProperty: (k) => props[k] ?? null, setProperty: (k, v) => { props[k] = v; } }),
    },
    DriveApp: {
      getFileById: (id) => ({
        getParents: () => { let done = false; return { hasNext: () => !done, next: () => { done = true; return { id: 'FOLDER' }; } }; },
        moveTo: (folder) => { log.moved = [id, folder.id]; },
      }),
    },
  };
  return { globals, log, forms, sheets, props };
}
