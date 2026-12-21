// DR データの検証と正規化。投稿エディタ・取り込みスクリプト・ビルドで共通に使う。

export const SUBMISSION_KEYS = [
  'title', 'committee', 'agenda', 'language', 'author',
  'sponsors', 'signatories', 'tags', 'opening', 'note',
  'preambular', 'operative',
];
// 公開済みファイルにだけ付く項目（取り込み時に自動で付与される）
export const STORED_KEYS = ['no', 'date', 'issue'];

export const LIMITS = {
  title: 160,
  committee: 100,
  agenda: 200,
  author: 40,
  opening: 100,
  note: 2000,
  name: 60,
  names: 60,
  tags: 8,
  tag: 20,
  phrase: 60,
  text: 2000,
  clauses: 120,
  subs: 26,
};

function str(v) {
  return typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim();
}

function strList(v) {
  if (v == null || v === '') return [];
  const arr = Array.isArray(v) ? v : String(v).split(/[,、\n]/);
  return arr.map(str).filter(Boolean);
}

function clauseList(v, depth, path, errors) {
  if (v == null) return [];
  if (!Array.isArray(v)) {
    errors.push(`${path} はリストで書いてください。`);
    return [];
  }
  return v.map((c, i) => {
    const here = `${path}[${i + 1}]`;
    if (typeof c === 'string') c = { text: c };
    if (!c || typeof c !== 'object' || Array.isArray(c)) {
      errors.push(`${here} の形式が正しくありません。`);
      return { phrase: '', text: '' };
    }
    const out = { phrase: str(c.phrase), text: str(c.text) };
    if (!out.phrase && !out.text) errors.push(`${here} が空です。`);
    if (out.phrase.length > LIMITS.phrase) errors.push(`${here} の決まり文句は ${LIMITS.phrase} 文字以内にしてください。`);
    if (out.text.length > LIMITS.text) errors.push(`${here} の本文は ${LIMITS.text} 文字以内にしてください。`);
    if (c.sub != null) {
      if (depth >= 2) {
        errors.push(`${here} のサブ条項は2段階までです。`);
      } else {
        const sub = clauseList(c.sub, depth + 1, `${here}.sub`, errors);
        if (sub.length > LIMITS.subs) errors.push(`${here} のサブ条項は ${LIMITS.subs} 個までです。`);
        if (sub.length) out.sub = sub;
      }
    }
    return out;
  });
}

function countClauses(list) {
  return (list || []).reduce((n, c) => n + 1 + countClauses(c.sub), 0);
}

/**
 * @param {unknown} input 読み込んだ YAML
 * @param {{stored?: boolean}} opts stored=true なら公開済みファイルとして no/date を必須にする
 * @returns {{ok: boolean, errors: string[], value: object}}
 */
export function validateDr(input, opts = {}) {
  const errors = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, errors: ['DR のデータが読み取れませんでした。YAML の形式を確認してください。'], value: {} };
  }
  const allowed = new Set([...SUBMISSION_KEYS, ...(opts.stored ? STORED_KEYS : [])]);
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) errors.push(`不明な項目「${key}」があります。`);
  }

  const v = {
    title: str(input.title),
    committee: str(input.committee),
    agenda: str(input.agenda),
    language: str(input.language) || 'ja',
    author: str(input.author),
    sponsors: strList(input.sponsors),
    signatories: strList(input.signatories),
    tags: strList(input.tags),
    opening: str(input.opening),
    note: str(input.note),
    preambular: clauseList(input.preambular, 0, 'preambular', errors),
    operative: clauseList(input.operative, 0, 'operative', errors),
  };

  const required = { title: 'タイトル', committee: '委員会', agenda: '議題', author: '投稿者名' };
  for (const [key, label] of Object.entries(required)) {
    if (!v[key]) errors.push(`${label}を入力してください。`);
  }
  for (const key of ['title', 'committee', 'agenda', 'author', 'opening', 'note']) {
    if (v[key].length > LIMITS[key]) errors.push(`${key} は ${LIMITS[key]} 文字以内にしてください。`);
  }
  if (!['en', 'ja'].includes(v.language)) errors.push('language は en か ja にしてください。');
  for (const key of ['sponsors', 'signatories']) {
    if (v[key].length > LIMITS.names) errors.push(`${key} は ${LIMITS.names} 件までです。`);
    if (v[key].some((n) => n.length > LIMITS.name)) errors.push(`${key} の各名前は ${LIMITS.name} 文字以内にしてください。`);
  }
  if (v.tags.length > LIMITS.tags) errors.push(`タグは ${LIMITS.tags} 個までです。`);
  if (v.tags.some((t) => t.length > LIMITS.tag)) errors.push(`タグは1つ ${LIMITS.tag} 文字以内にしてください。`);
  if (v.operative.length === 0) errors.push('主文（operative clauses）を1つ以上書いてください。');
  if (countClauses(v.preambular) + countClauses(v.operative) > LIMITS.clauses) {
    errors.push(`条項は合計 ${LIMITS.clauses} 個までです。`);
  }

  if (opts.stored) {
    v.no = Number(input.no);
    if (!Number.isInteger(v.no) || v.no < 1) errors.push('no は 1 以上の整数にしてください。');
    v.date = str(input.date);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v.date)) errors.push('date は YYYY-MM-DD の形式にしてください。');
    if (input.issue != null) v.issue = Number(input.issue);
  }

  return { ok: errors.length === 0, errors, value: v };
}

// 保存・投稿用に、空の項目を省いたオブジェクトにする（YAML を読みやすくするため）
export function compact(v) {
  const order = [...STORED_KEYS, ...SUBMISSION_KEYS];
  const out = {};
  for (const key of order) {
    const val = v[key];
    if (val == null || val === '' || (Array.isArray(val) && val.length === 0)) continue;
    if (key === 'preambular' || key === 'operative') out[key] = val.map(compactClause);
    else out[key] = val;
  }
  return out;
}

function compactClause(c) {
  const out = {};
  if (c.phrase) out.phrase = c.phrase;
  if (c.text) out.text = c.text;
  if (c.sub?.length) out.sub = c.sub.map(compactClause);
  return out;
}
