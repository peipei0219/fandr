// 投稿エディタ: フォーム入力 → 決議案プレビュー → GitHub Issue への投稿
import { renderSheet } from './lib/render.js';
import { validateDr, compact } from './lib/validate.js';
import { PHRASES } from './lib/phrases.js';
import { dump } from './lib/js-yaml.mjs';

const STORAGE_KEY = 'fandr:draft:v1';
const MAX_URL = 7000;

const config = JSON.parse(document.getElementById('site-config').textContent);
const form = document.getElementById('dr-form');
const preview = document.getElementById('preview');
const problemsEl = document.getElementById('problems');
const noteEl = document.getElementById('submit-note');

const SCALARS = ['title', 'committee', 'agenda', 'sponsors', 'signatories', 'opening', 'author', 'tags', 'note'];

const emptyClause = () => ({ phrase: '', text: '' });
const blankState = () => ({
  language: 'ja',
  title: '', committee: '', agenda: '', sponsors: '', signatories: '', opening: '',
  author: '', tags: '', note: '',
  preambular: [emptyClause()],
  operative: [emptyClause()],
});

let state = loadDraft() || blankState();
let showAllProblems = false;

function loadDraft() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw);
    return { ...blankState(), ...s };
  } catch {
    return null;
  }
}

function saveDraft() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    noteEl.textContent = 'このブラウザでは下書きを保存できません。投稿前にページを閉じないでください。';
  }
}

// ---- パス操作（["operative", 0, "sub", 1] のような配列でたどる）----
function getAt(path) {
  return path.reduce((obj, key) => obj[key], state);
}
function parentList(path) {
  return { list: getAt(path.slice(0, -1)), index: path[path.length - 1] };
}

// ---- 条項エディタの描画 ----
function clauseEditor(clause, path, depth, kind) {
  const el = document.createElement('div');
  el.className = `clause depth-${depth}`;
  const label = labelFor(path, depth, kind);
  const isLast = (() => { const { list, index } = parentList(path); return index === list.length - 1; })();
  const isFirst = path[path.length - 1] === 0;
  const listId = kind === 'pre' ? 'phrases-pre' : 'phrases-op';
  const p = JSON.stringify(path);
  el.innerHTML = `
    <div class="clause-head">
      <span class="clause-label">${label}</span>
      <span class="clause-actions">
        <button type="button" class="icon" data-action="up" aria-label="${label}を上へ" ${isFirst ? 'disabled' : ''}>↑</button>
        <button type="button" class="icon" data-action="down" aria-label="${label}を下へ" ${isLast ? 'disabled' : ''}>↓</button>
        ${kind !== 'pre' && depth < 2 ? '<button type="button" class="small" data-action="add-sub">サブ条項を追加</button>' : ''}
        <button type="button" class="small" data-action="remove">削除</button>
      </span>
    </div>
    <div class="clause-fields">
      <label class="field phrase"><span>決まり文句</span><input data-field="phrase" list="${depth === 0 ? listId : ''}" maxlength="60"></label>
      <label class="field text"><span>本文</span><textarea data-field="text" rows="2" maxlength="2000"></textarea></label>
    </div>
    <div class="clause-subs"></div>`;
  el.dataset.path = p;
  el.querySelector('[data-field="phrase"]').value = clause.phrase || '';
  el.querySelector('[data-field="text"]').value = clause.text || '';
  const subs = el.querySelector('.clause-subs');
  (clause.sub || []).forEach((s, i) => subs.append(clauseEditor(s, [...path, 'sub', i], depth + 1, kind)));
  return el;
}

function labelFor(path, depth, kind) {
  const i = path[path.length - 1];
  if (depth === 0) return kind === 'pre' ? `前文 ${i + 1}` : `主文 ${i + 1}`;
  if (depth === 1) return `(${String.fromCharCode(97 + (i % 26))})`;
  return `(${['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x'][i] || i + 1})`;
}

function renderClauses() {
  for (const key of ['preambular', 'operative']) {
    const container = form.querySelector(`[data-list="${key}"]`);
    container.replaceChildren(...state[key].map((c, i) => clauseEditor(c, [key, i], 0, key === 'preambular' ? 'pre' : 'op')));
  }
}

function renderLanguage() {
  const lang = state.language;
  form.classList.toggle('lang-ja', lang === 'ja');
  form.classList.toggle('lang-en', lang === 'en');
  for (const h of form.querySelectorAll('[data-hint-lang]')) h.hidden = h.dataset.hintLang !== lang;
  for (const kind of ['pre', 'op']) {
    document.getElementById(`phrases-${kind}`).replaceChildren(
      ...PHRASES[lang][kind].map((v) => Object.assign(document.createElement('option'), { value: v })),
    );
  }
  form.opening.placeholder = lang === 'ja' ? '空欄なら「総会は、」' : 'Leave blank for "The General Assembly,"';
}

function fillScalars() {
  for (const key of SCALARS) form.elements[key].value = state[key] || '';
  for (const r of form.querySelectorAll('input[name="language"]')) r.checked = r.value === state.language;
}

// ---- 検証・プレビュー ----
function currentValue() {
  return validateDr({
    title: state.title, committee: state.committee, agenda: state.agenda,
    language: state.language, author: state.author,
    sponsors: state.sponsors, signatories: state.signatories, tags: state.tags,
    opening: state.opening, note: state.note,
    preambular: pruneEmpty(state.preambular),
    operative: pruneEmpty(state.operative),
  });
}

// 書きかけの空条項は投稿データから外す（エラーにしない）
function pruneEmpty(list) {
  return (list || [])
    .map((c) => ({ ...c, sub: c.sub ? pruneEmpty(c.sub) : undefined }))
    .filter((c) => (c.phrase || '').trim() || (c.text || '').trim() || c.sub?.length)
    .map((c) => (c.sub?.length ? c : { phrase: c.phrase, text: c.text }));
}

function today() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function update() {
  const result = currentValue();
  preview.innerHTML = renderSheet({ ...result.value, date: today() }, { draft: true });
  const errors = result.errors;
  if (errors.length === 0) {
    problemsEl.className = 'problems ok';
    problemsEl.innerHTML = '<p>投稿できる状態です。</p>';
  } else {
    problemsEl.className = `problems${showAllProblems ? ' alert' : ''}`;
    const shown = showAllProblems ? errors : errors.slice(0, 3);
    problemsEl.innerHTML = `<p>投稿前に直すところが ${errors.length} 件あります。</p><ul>${shown.map((e) => `<li>${escape(e)}</li>`).join('')}</ul>${!showAllProblems && errors.length > 3 ? `<p class="more">ほか ${errors.length - 3} 件</p>` : ''}`;
  }
  saveDraft();
  return result;
}

function escape(s) {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

function toYaml(value) {
  return dump(compact(value), { lineWidth: -1, noRefs: true });
}

// ---- イベント ----
form.addEventListener('input', (e) => {
  const t = e.target;
  if (t.name === 'language') {
    state.language = t.value;
    renderLanguage();
  } else if (SCALARS.includes(t.name)) {
    state[t.name] = t.value;
  } else if (t.dataset.field) {
    const path = JSON.parse(t.closest('.clause').dataset.path);
    getAt(path)[t.dataset.field] = t.value;
  }
  update();
});

form.addEventListener('click', (e) => {
  const button = e.target.closest('button');
  if (!button) return;
  if (button.dataset.add) {
    state[button.dataset.add].push(emptyClause());
    renderClauses();
    update();
    const items = form.querySelectorAll(`[data-list="${button.dataset.add}"] > .clause`);
    items[items.length - 1]?.querySelector('textarea, input')?.focus();
    return;
  }
  const action = button.dataset.action;
  if (!action) return;
  const clauseEl = button.closest('.clause');
  const path = JSON.parse(clauseEl.dataset.path);
  const { list, index } = parentList(path);
  let focusPath = path;
  if (action === 'remove') {
    list.splice(index, 1);
    if (list.length === 0 && path.length > 2) delete getAt(path.slice(0, -2)).sub;
    focusPath = null;
  } else if (action === 'up' && index > 0) {
    [list[index - 1], list[index]] = [list[index], list[index - 1]];
    focusPath = [...path.slice(0, -1), index - 1];
  } else if (action === 'down' && index < list.length - 1) {
    [list[index + 1], list[index]] = [list[index], list[index + 1]];
    focusPath = [...path.slice(0, -1), index + 1];
  } else if (action === 'add-sub') {
    const clause = getAt(path);
    clause.sub = clause.sub || [];
    clause.sub.push(emptyClause());
    focusPath = [...path, 'sub', clause.sub.length - 1];
  }
  renderClauses();
  update();
  if (focusPath) {
    const target = form.querySelector(`.clause[data-path='${JSON.stringify(focusPath)}']`);
    const sel = action === 'add-sub' ? 'textarea' : `[data-action="${action}"]`;
    (target?.querySelector(sel) || target?.querySelector('textarea'))?.focus();
  }
});

function flash(button, text) {
  const label = button.textContent;
  button.textContent = text;
  setTimeout(() => { button.textContent = label; }, 2200);
}

function ready() {
  const result = update();
  if (!result.ok) {
    showAllProblems = true;
    update();
    problemsEl.setAttribute('tabindex', '-1');
    problemsEl.focus();
    return null;
  }
  return result.value;
}

document.getElementById('submit-github').addEventListener('click', async () => {
  const value = ready();
  if (!value) return;
  const yaml = toYaml(value);
  const base = `https://github.com/${config.repo}/issues/new`;
  const params = new URLSearchParams({ template: config.issueTemplate, title: `[DR] ${value.title}`, dr: yaml });
  let url = `${base}?${params}`;
  if (url.length > MAX_URL) {
    params.delete('dr');
    url = `${base}?${params}`;
    try {
      await navigator.clipboard.writeText(yaml);
      noteEl.textContent = 'DRが長いため、内容をクリップボードにコピーしました。開いたフォームの「DR本文」欄に貼り付けてから送信してください。';
    } catch {
      noteEl.textContent = 'DRが長いため自動で入力できません。「YAMLをコピー」でコピーしてから、開いたフォームに貼り付けてください。';
    }
  } else {
    noteEl.textContent = 'GitHub の投稿フォームを開きました。内容を確認して送信してください。';
  }
  window.open(url, '_blank', 'noopener');
});

document.getElementById('copy-yaml').addEventListener('click', async (e) => {
  const value = ready();
  if (!value) return;
  try {
    await navigator.clipboard.writeText(toYaml(value));
    flash(e.currentTarget, 'コピーしました');
  } catch {
    flash(e.currentTarget, 'コピーできませんでした');
  }
});

document.getElementById('download-yaml').addEventListener('click', () => {
  const value = ready();
  if (!value) return;
  const blob = new Blob([toYaml(value)], { type: 'text/yaml' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'fan-dr.yaml' });
  a.click();
  URL.revokeObjectURL(a.href);
});

document.getElementById('reset').addEventListener('click', () => {
  if (!confirm('入力した内容をすべて消して書き直しますか？')) return;
  state = blankState();
  showAllProblems = false;
  fillScalars();
  renderLanguage();
  renderClauses();
  update();
});

fillScalars();
renderLanguage();
renderClauses();
update();
