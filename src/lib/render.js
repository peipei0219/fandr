// DR を「決議案の紙面」として描画する共通モジュール。
// ビルド（Node）と投稿エディタのプレビュー（ブラウザ）の両方から読み込む。

const LABELS = {
  en: {
    org: 'Fan Draft Resolutions',
    distr: 'Distr.: Fan',
    original: 'Original: English',
    kind: 'Draft resolution',
    agenda: 'Agenda item',
    sponsors: 'Sponsors',
    signatories: 'Signatories',
    opening: 'The General Assembly,',
  },
  ja: {
    org: 'ファンDR',
    distr: '配布：ファン',
    original: '原文：日本語',
    kind: '決議案',
    agenda: '議題',
    sponsors: '提出国',
    signatories: '署名国',
    opening: '総会は、',
  },
};

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export function labels(language) {
  return LABELS[language] || LABELS.en;
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// エスケープしたうえで *強調* だけを <em> にする。
export function inline(text) {
  return escapeHtml(text).replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
}

export function symbolOf(dr) {
  if (!dr.no) return 'FDR/—/DRAFT';
  const year = (dr.date || '').slice(0, 4) || '—';
  return `FDR/${year}/${dr.no}`;
}

export function formatDate(iso, language) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
  if (!m) return '';
  const [, y, mo, d] = m;
  if (language === 'ja') return `${Number(y)}年${Number(mo)}月${Number(d)}日`;
  return `${Number(d)} ${MONTHS[Number(mo) - 1]} ${y}`;
}

// 句読点を強調の外に出す: "Recalling," → ["Recalling", ","]
function splitTrailing(phrase) {
  const m = /^(.*?)([\s、。，．,.;:；：]*)$/s.exec(phrase || '');
  return [m[1], m[2]];
}

function clauseHtml(clause, kind, language) {
  const tag = kind === 'pre' ? 'em' : 'u';
  const [word, punct] = splitTrailing(clause.phrase || '');
  const phrase = word ? `<${tag} class="phrase">${inline(word)}</${tag}>${escapeHtml(punct)}` : '';
  const text = inline(clause.text || '');
  if (language === 'ja') return `${text}${phrase}`;
  return phrase && text ? `${phrase} ${text}` : phrase || text;
}

function subLabel(depth, index) {
  if (depth === 1) return `(${String.fromCharCode(97 + (index % 26))})`;
  return `(${toRoman(index + 1)})`;
}

function toRoman(n) {
  const map = [[10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
  let out = '';
  for (const [v, s] of map) while (n >= v) { out += s; n -= v; }
  return out;
}

function subsHtml(subs, depth, language) {
  if (!Array.isArray(subs) || subs.length === 0) return '';
  const items = subs
    .map((s, i) => `<li><span class="num">${subLabel(depth, i)}</span><span class="body">${clauseHtml(s, 'sub', language)}${subsHtml(s.sub, depth + 1, language)}</span></li>`)
    .join('');
  return `<ol class="subs depth-${depth}">${items}</ol>`;
}

function listLine(label, names, language) {
  if (!Array.isArray(names) || names.length === 0) return '';
  const sep = language === 'ja' ? '、' : ', ';
  return `<p class="sheet-line"><span class="sheet-line-label">${escapeHtml(label)}${colon(language)}</span>${names.map(escapeHtml).join(sep)}</p>`;
}

function colon(language) {
  return language === 'ja' ? '：' : ': ';
}

function placeholder(value, text, draft) {
  if (value) return inline(value);
  return draft ? `<span class="placeholder">${escapeHtml(text)}</span>` : '';
}

// DR 全体を紙面として描画する。draft=true なら空欄に見出しを薄く表示する（エディタ用）。
export function renderSheet(dr, { draft = false } = {}) {
  const language = dr.language === 'ja' ? 'ja' : 'en';
  const L = labels(language);
  const date = formatDate(dr.date, language);
  const pre = (dr.preambular || [])
    .map((c) => `<p class="pre">${clauseHtml(c, 'pre', language)}</p>`)
    .join('');
  const ops = (dr.operative || [])
    .map((c, i) => `<li><span class="num">${i + 1}.</span><span class="body">${clauseHtml(c, 'op', language)}${subsHtml(c.sub, 1, language)}</span></li>`)
    .join('');

  return `<article class="sheet" lang="${language}">
  <header class="sheet-head">
    <div class="sheet-org">${escapeHtml(L.org)}</div>
    <div class="sheet-symbol">${escapeHtml(symbolOf(dr))}</div>
  </header>
  <div class="sheet-meta">
    <div class="sheet-committee">${placeholder(dr.committee, language === 'ja' ? '委員会' : 'Committee', draft)}</div>
    <div class="sheet-distr">${escapeHtml(L.distr)}<br>${escapeHtml(date)}${date ? '<br>' : ''}${escapeHtml(L.original)}</div>
  </div>
  <div class="sheet-front">
    ${dr.agenda || draft ? `<p class="sheet-line"><span class="sheet-line-label">${escapeHtml(L.agenda)}${colon(language)}</span>${placeholder(dr.agenda, language === 'ja' ? '議題' : 'Agenda', draft)}</p>` : ''}
    ${listLine(L.sponsors, dr.sponsors, language)}
    ${listLine(L.signatories, dr.signatories, language)}
  </div>
  <p class="sheet-kind">${escapeHtml(L.kind)}</p>
  <h1 class="sheet-title">${placeholder(dr.title, language === 'ja' ? 'タイトル' : 'Title', draft)}</h1>
  <p class="sheet-opening">${inline(dr.opening || L.opening)}</p>
  <div class="sheet-pre">${pre}</div>
  <ol class="sheet-ops">${ops || (draft ? `<li><span class="num">1.</span><span class="body"><span class="placeholder">${language === 'ja' ? '主文' : 'Operative clause'}</span></span></li>` : '')}</ol>
</article>`;
}

// コピー用のプレーンテキスト。会議でそのまま貼れる形にする。
export function toPlainText(dr) {
  const language = dr.language === 'ja' ? 'ja' : 'en';
  const L = labels(language);
  const sep = language === 'ja' ? '：' : ': ';
  const join = (c) => {
    const phrase = c.phrase || '';
    const text = c.text || '';
    if (language === 'ja') return `${text}${phrase}`;
    return [phrase, text].filter(Boolean).join(' ');
  };
  const lines = [symbolOf(dr), dr.committee || ''];
  if (dr.agenda) lines.push(`${L.agenda}${sep}${dr.agenda}`);
  if (dr.sponsors?.length) lines.push(`${L.sponsors}${sep}${dr.sponsors.join(', ')}`);
  if (dr.signatories?.length) lines.push(`${L.signatories}${sep}${dr.signatories.join(', ')}`);
  lines.push('', dr.title || '', '', dr.opening || L.opening, '');
  for (const c of dr.preambular || []) lines.push(join(c), '');
  (dr.operative || []).forEach((c, i) => {
    lines.push(`${i + 1}. ${join(c)}`);
    (c.sub || []).forEach((s, j) => {
      lines.push(`    ${subLabel(1, j)} ${join(s)}`);
      (s.sub || []).forEach((t, k) => lines.push(`        ${subLabel(2, k)} ${join(t)}`));
    });
    lines.push('');
  });
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}
