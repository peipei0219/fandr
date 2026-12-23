// FUNDR フォーム: 名簿（Apps Script 経由）から宛先を並べ、書いたメッセージを送る。
import { CONFIG } from './config.js';

const DRAFT_KEY = 'fundr:draft:v1';
const GROUPS = [
  { kind: 'staff', title: '会議運営' },
  { kind: 'delegate', title: '大使' },
  { kind: 'extra', title: 'そのほか' },
];

const $ = (id) => document.getElementById(id);
const form = $('fundr');
const statusEl = $('status');
const groupsEl = $('groups');
const writtenEl = $('written');
const sendButton = $('send');
const sendError = $('send-error');

let recipients = [];
let draft = loadDraft();

function loadDraft() {
  try {
    return JSON.parse(localStorage.getItem(DRAFT_KEY)) || {};
  } catch {
    return {};
  }
}
function saveDraft() {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // 保存できなくても送信はできるので黙っておく
  }
}

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else if (k === 'dataset') Object.assign(node.dataset, v);
    else node.setAttribute(k, v);
  }
  node.append(...children.filter((c) => c != null && c !== ''));
  return node;
}

function card(r, i) {
  const id = `m-${i}`;
  const textarea = el('textarea', { id, name: r.label, rows: '3', maxlength: '5000', placeholder: 'メッセージを書く' });
  textarea.value = draft[r.label] || '';
  const label = el('label', { for: id, class: 'card-label' },
    r.group ? el('span', { class: 'card-group' }, r.group) : null,
    el('span', { class: 'card-name' }, r.name),
    r.romaji ? el('span', { class: 'card-romaji', lang: 'en' }, r.romaji) : null,
  );
  const search = [r.label, r.romaji].join(' ').toLowerCase().replace(/[\s\u3000]/g, '');
  const node = el('div', { class: 'card', dataset: { search } }, label, textarea);
  node.classList.toggle('is-written', Boolean(textarea.value.trim()));
  return node;
}

function render() {
  let i = 0;
  groupsEl.replaceChildren(
    ...GROUPS.map(({ kind, title }) => {
      const list = recipients.filter((r) => r.kind === kind);
      if (!list.length) return null;
      return el('section', { class: 'group' },
        el('h2', {}, title, el('small', {}, `${list.length}人`)),
        el('div', { class: 'cards' }, ...list.map((r) => card(r, i++))),
      );
    }).filter(Boolean),
  );
  for (const t of groupsEl.querySelectorAll('textarea')) autoGrow(t);
}

function autoGrow(t) {
  t.style.height = 'auto';
  t.style.height = `${Math.max(t.scrollHeight + 2, 88)}px`;
}

function messages() {
  const out = {};
  for (const t of groupsEl.querySelectorAll('textarea')) {
    if (t.value.trim()) out[t.name] = t.value;
  }
  return out;
}

function updateCount() {
  const n = Object.keys(messages()).length;
  writtenEl.textContent = n ? `${n}人に書いています` : 'まだ誰にも書いていません';
  sendButton.disabled = n === 0;
}

function applyFilter() {
  const q = $('search').value.toLowerCase().replace(/[\s\u3000]/g, '');
  const onlyWritten = $('only-written').checked;
  let shown = 0;
  for (const section of groupsEl.querySelectorAll('.group')) {
    let inGroup = 0;
    for (const c of section.querySelectorAll('.card')) {
      const ok = (!q || c.dataset.search.includes(q)) && (!onlyWritten || c.classList.contains('is-written'));
      c.hidden = !ok;
      if (ok) inGroup += 1;
    }
    section.hidden = inGroup === 0;
    shown += inGroup;
  }
  $('no-match').hidden = shown !== 0;
}

async function loadRecipients() {
  if (!CONFIG.endpoint) {
    throw new Error('送信先が設定されていません。site/config.js の endpoint に Apps Script の URL を入れてください。');
  }
  const res = await fetch(CONFIG.endpoint, { method: 'GET' });
  if (!res.ok) throw new Error(`名簿を読み込めませんでした（${res.status}）。時間をおいて再読み込みしてください。`);
  const data = await res.json();
  if (!data.ok || !Array.isArray(data.recipients)) {
    throw new Error(data.error || '名簿を読み込めませんでした。時間をおいて再読み込みしてください。');
  }
  return data.recipients;
}

async function send(e) {
  e.preventDefault();
  const body = messages();
  const count = Object.keys(body).length;
  if (!count) return;
  sendButton.disabled = true;
  sendButton.textContent = '送信中…';
  sendError.hidden = true;
  try {
    // text/plain にすると Apps Script へのリクエストでプリフライトが起きない
    const res = await fetch(CONFIG.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ messages: body }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) throw new Error(data.error || `送信できませんでした（${res.status}）。`);
    draft = {};
    saveDraft();
    form.hidden = true;
    $('done-detail').textContent = `${count}人へのメッセージを送りました。`;
    $('done').hidden = false;
    $('done').focus();
    window.scrollTo({ top: 0 });
  } catch (err) {
    sendError.textContent = `${err.message} 書いた内容はこのブラウザに残っているので、もう一度「送信」を押してください。`;
    sendError.hidden = false;
  } finally {
    sendButton.textContent = '送信';
    updateCount();
  }
}

form.addEventListener('input', (e) => {
  const t = e.target;
  if (t.tagName === 'TEXTAREA') {
    if (t.value.trim()) draft[t.name] = t.value;
    else delete draft[t.name];
    saveDraft();
    autoGrow(t);
    t.closest('.card').classList.toggle('is-written', Boolean(t.value.trim()));
    updateCount();
  } else {
    applyFilter();
  }
});
form.addEventListener('change', (e) => {
  if (e.target.id === 'only-written') applyFilter();
});
form.addEventListener('submit', send);
$('again').addEventListener('click', () => {
  render();
  form.reset();
  updateCount();
  applyFilter();
  $('done').hidden = true;
  form.hidden = false;
  window.scrollTo({ top: 0 });
});

async function start() {
  document.title = CONFIG.title || 'FUNDR';
  $('title').textContent = CONFIG.title || 'FUNDR';
  $('description').textContent = CONFIG.description || '';
  try {
    recipients = await loadRecipients();
    // 名簿から外れた人宛ての下書きは捨てる
    const labels = new Set(recipients.map((r) => r.label));
    for (const k of Object.keys(draft)) if (!labels.has(k)) delete draft[k];
    render();
    updateCount();
    statusEl.hidden = true;
    form.hidden = false;
  } catch (err) {
    statusEl.textContent = err.message;
    statusEl.classList.add('is-error');
  }
}

start();
