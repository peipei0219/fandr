// content/drs/*.yaml から静的サイトを dist/ に書き出す。
// 使い方: node scripts/build.mjs   （BASE_PATH=/fandr/ のようにサブパスも指定可）
import { readFile, readdir, writeFile, mkdir, rm, cp } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { load, CORE_SCHEMA } from 'js-yaml';
import { renderSheet, escapeHtml, inline, symbolOf, formatDate, toPlainText } from '../src/lib/render.js';
import { validateDr } from '../src/lib/validate.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'dist');

function normalizeBase(b) {
  let base = b || '/';
  if (!base.startsWith('/')) base = `/${base}`;
  if (!base.endsWith('/')) base = `${base}/`;
  return base;
}

export async function loadDrs() {
  const dir = path.join(root, 'content', 'drs');
  const files = (await readdir(dir)).filter((f) => f.endsWith('.yaml') || f.endsWith('.yml')).sort();
  const drs = [];
  const problems = [];
  for (const file of files) {
    const raw = await readFile(path.join(dir, file), 'utf8');
    let data;
    try {
      data = load(raw, { schema: CORE_SCHEMA });
    } catch (e) {
      problems.push(`${file}: YAML を読み込めません (${e.message})`);
      continue;
    }
    const { ok, errors, value } = validateDr(data, { stored: true });
    if (!ok) {
      problems.push(...errors.map((m) => `${file}: ${m}`));
      continue;
    }
    drs.push({ ...value, file, raw });
  }
  const seen = new Set();
  for (const dr of drs) {
    if (seen.has(dr.no)) problems.push(`${dr.file}: no ${dr.no} が重複しています`);
    seen.add(dr.no);
  }
  drs.sort((a, b) => b.no - a.no);
  return { drs, problems };
}

function layout({ base, config, title, description, body, active = '', scripts = [], bodyClass = '' }) {
  const pageTitle = title ? `${title} | ${config.title}` : `${config.title} | 模擬国連のファンDRアーカイブ`;
  const nav = [
    ['list', '', 'DRを読む'],
    ['submit', 'submit/', 'DRを投稿する'],
    ['guide', 'guide/', '書き方と掲載まで'],
  ]
    .map(([key, href, label]) => `<a href="${base}${href}"${active === key ? ' aria-current="page"' : ''}>${label}</a>`)
    .join('');
  return `<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(pageTitle)}</title>
<meta name="description" content="${escapeHtml(description || config.description)}">
<meta property="og:title" content="${escapeHtml(pageTitle)}">
<meta property="og:description" content="${escapeHtml(description || config.description)}">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=BIZ+UDPGothic:wght@400;700&family=Noto+Serif+JP:wght@400;600&display=swap">
<link rel="stylesheet" href="${base}assets/styles.css">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='6' fill='%2314213d'/%3E%3Ctext x='16' y='22' font-family='sans-serif' font-size='14' font-weight='700' fill='white' text-anchor='middle'%3EDR%3C/text%3E%3C/svg%3E">
</head>
<body class="${bodyClass}">
<a class="skip" href="#main">本文へ移動</a>
<header class="site-head">
  <a class="brand" href="${base}"><span class="brand-mark">FDR/</span><span class="brand-name">${escapeHtml(config.title)}</span></a>
  <nav class="site-nav" aria-label="サイト">${nav}</nav>
</header>
<main id="main">
${body}
</main>
<footer class="site-foot">
  <p>${escapeHtml(config.title)} は模擬国連の参加者が趣味で書いた決議案を集めた非公式のアーカイブです。国際連合とは関係ありません。</p>
</footer>
${scripts.map((s) => `<script type="module" src="${base}assets/${s}"></script>`).join('\n')}
</body>
</html>
`;
}

function docRow(dr, base) {
  const search = [dr.title, dr.agenda, dr.committee, dr.author, ...dr.sponsors, ...dr.tags].join(' ').toLowerCase();
  return `<li class="doc" data-committee="${escapeHtml(dr.committee)}" data-lang="${dr.language}" data-tags="${escapeHtml(dr.tags.join('\n'))}" data-search="${escapeHtml(search)}">
  <a href="${base}dr/${dr.no}/">
    <span class="doc-symbol">${escapeHtml(symbolOf(dr))}</span>
    <span class="doc-main">
      <span class="doc-title" lang="${dr.language}">${inline(dr.title)}</span>
      <span class="doc-committee" lang="${dr.language}">${escapeHtml(dr.committee)}</span>
    </span>
    <span class="doc-side">
      <span class="doc-author">${escapeHtml(dr.author)}</span>
      <time datetime="${dr.date}">${escapeHtml(formatDate(dr.date, 'ja'))}</time>
    </span>
  </a>
</li>`;
}

function indexPage(drs, base, config) {
  const latest = drs[0];
  const committees = [...new Set(drs.map((d) => d.committee))].sort((a, b) => a.localeCompare(b, 'ja'));
  const tagCounts = new Map();
  for (const d of drs) for (const t of d.tags) tagCounts.set(t, (tagCounts.get(t) || 0) + 1);
  const tags = [...tagCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ja'));

  const hero = `<section class="hero">
  <div class="hero-text">
    <h1>会議の外で書かれた<br>決議案を集めています。</h1>
    <p>模擬国連のファンDRアーカイブです。大会で出しきれなかった案も、ありえない議題で書いた一本も、ここに投稿すると決議案の体裁で公開されます。</p>
    <p class="hero-actions"><a class="button" href="${base}submit/">DRを書いて投稿する</a><a class="text-link" href="${base}guide/">掲載までの流れ</a></p>
  </div>
  ${latest ? `<a class="hero-sheet" href="${base}dr/${latest.no}/" aria-label="最新のDR: ${escapeHtml(latest.title)}">
    <span class="hero-sheet-label">最新の投稿</span>
    <div class="hero-sheet-crop">${renderSheet(latest)}</div>
  </a>` : ''}
</section>`;

  const filters = `<form class="filters" role="search" aria-label="DRを絞り込む">
  <label class="field field-search"><span>キーワード</span><input type="search" name="q" placeholder="タイトル、議題、国名、投稿者"></label>
  <label class="field"><span>委員会</span><select name="committee"><option value="">すべての委員会</option>${committees.map((c) => `<option>${escapeHtml(c)}</option>`).join('')}</select></label>
  <fieldset class="field seg"><legend>言語</legend>
    <label><input type="radio" name="lang" value="" checked><span>すべて</span></label>
    <label><input type="radio" name="lang" value="ja"><span>日本語</span></label>
    <label><input type="radio" name="lang" value="en"><span>English</span></label>
  </fieldset>
  ${tags.length ? `<fieldset class="field tags"><legend>タグ</legend>${tags.map(([t, n]) => `<label class="tag-toggle"><input type="checkbox" name="tag" value="${escapeHtml(t)}"><span>${escapeHtml(t)} <small>${n}</small></span></label>`).join('')}</fieldset>` : ''}
</form>`;

  const list = drs.length
    ? `<ol class="docs" id="docs">${drs.map((d) => docRow(d, base)).join('\n')}</ol>
  <p class="empty" id="empty" hidden>条件に合うDRはありません。キーワードを短くするか、絞り込みを外してください。</p>`
    : `<p class="empty">まだDRがありません。<a href="${base}submit/">最初の1本を投稿する</a></p>`;

  const body = `${hero}
<section class="archive" aria-labelledby="archive-title">
  <div class="archive-head">
    <h2 id="archive-title">文書一覧</h2>
    <p class="count"><span id="count">${drs.length}</span> 件</p>
  </div>
  ${filters}
  ${list}
</section>`;
  return layout({ base, config, body, active: 'list', scripts: ['list.js'] });
}

function drPage(dr, drs, base, config) {
  const idx = drs.indexOf(dr);
  const newer = drs[idx - 1];
  const older = drs[idx + 1];
  const body = `<div class="dr-page">
  <div class="dr-tools" role="toolbar" aria-label="この文書">
    <a class="text-link" href="${base}">一覧に戻る</a>
    <span class="dr-tools-actions">
      <button type="button" class="button-quiet" data-copy>本文をコピー</button>
      <button type="button" class="button-quiet" data-print>印刷する</button>
      <a class="button-quiet" href="${base}dr/${dr.no}/dr.yaml" download="fdr-${dr.no}.yaml">YAMLを保存</a>
    </span>
  </div>
  ${renderSheet(dr)}
  <aside class="dr-about" aria-label="投稿について">
    <p class="dr-author">投稿者 <strong>${escapeHtml(dr.author)}</strong><time datetime="${dr.date}">${escapeHtml(formatDate(dr.date, 'ja'))}</time></p>
    ${dr.note ? `<div class="dr-note">${dr.note.split(/\n{2,}/).map((p) => `<p>${inline(p).replace(/\n/g, '<br>')}</p>`).join('')}</div>` : ''}
    ${dr.tags.length ? `<p class="dr-tags">${dr.tags.map((t) => `<a href="${base}?tag=${encodeURIComponent(t)}">${escapeHtml(t)}</a>`).join('')}</p>` : ''}
  </aside>
  <nav class="dr-pager" aria-label="前後のDR">
    ${older ? `<a href="${base}dr/${older.no}/" rel="prev"><small>ひとつ前</small><span>${inline(older.title)}</span></a>` : '<span></span>'}
    ${newer ? `<a href="${base}dr/${newer.no}/" rel="next"><small>ひとつ後</small><span>${inline(newer.title)}</span></a>` : '<span></span>'}
  </nav>
  <script type="application/json" id="dr-text">${JSON.stringify(toPlainText(dr)).replace(/</g, '\\u003c')}</script>
</div>`;
  return layout({
    base, config, body,
    title: `${symbolOf(dr)} ${dr.title}`,
    description: `${dr.committee}／${dr.agenda}`,
    scripts: ['dr.js'],
  });
}

function submitPage(base, config) {
  const body = `<div class="editor-page">
  <div class="editor-intro">
    <h1>DRを投稿する</h1>
    <p>左のフォームに書くと、右に決議案の紙面が組み上がります。書き終えたら GitHub に投稿してください。運営が確認したあと、文書番号がついて一覧に載ります。</p>
  </div>
  <div class="editor" id="editor">
    <form class="editor-form" id="dr-form" novalidate>
      <fieldset class="block">
        <legend>基本情報</legend>
        <fieldset class="field seg"><legend>原文の言語</legend>
          <label><input type="radio" name="language" value="ja" checked><span>日本語</span></label>
          <label><input type="radio" name="language" value="en"><span>English</span></label>
        </fieldset>
        <label class="field"><span>タイトル <em class="req">必須</em></span><input name="title" maxlength="160" required></label>
        <label class="field"><span>委員会 <em class="req">必須</em></span><input name="committee" maxlength="100" list="committee-list" required placeholder="例: 国連総会第3委員会"></label>
        <label class="field"><span>議題 <em class="req">必須</em></span><input name="agenda" maxlength="200" required></label>
        <label class="field"><span>提出国</span><input name="sponsors" placeholder="カンマか読点で区切る: 日本、ケニア"></label>
        <label class="field"><span>署名国</span><input name="signatories" placeholder="カンマか読点で区切る"></label>
        <label class="field"><span>書き出し</span><input name="opening" maxlength="100" placeholder="空欄なら「総会は、」"></label>
      </fieldset>

      <fieldset class="block">
        <legend>前文 <small>preambular clauses</small></legend>
        <p class="hint" data-hint-lang="ja">日本語では本文のあとに決まり文句が入ります（例: 本文「…を」＋決まり文句「想起し、」）。</p>
        <p class="hint" data-hint-lang="en" hidden>The phrase is set in italics. End each clause with a comma.</p>
        <div class="clauses" data-list="preambular"></div>
        <button type="button" class="button-quiet" data-add="preambular">前文を追加</button>
      </fieldset>

      <fieldset class="block">
        <legend>主文 <small>operative clauses</small> <em class="req">1つ以上</em></legend>
        <p class="hint" data-hint-lang="ja">番号は自動でつきます。サブ条項は (a)(b)…、その下は (i)(ii)… になります。</p>
        <p class="hint" data-hint-lang="en" hidden>The phrase is underlined. End with a semicolon, and the last clause with a period.</p>
        <div class="clauses" data-list="operative"></div>
        <button type="button" class="button-quiet" data-add="operative">主文を追加</button>
      </fieldset>

      <fieldset class="block">
        <legend>投稿者について</legend>
        <label class="field"><span>投稿者名 <em class="req">必須</em></span><input name="author" maxlength="40" required placeholder="ペンネームでかまいません"></label>
        <label class="field"><span>タグ</span><input name="tags" placeholder="カンマか読点で区切る（8個まで）: ネタ、環境"></label>
        <label class="field"><span>ひとこと</span><textarea name="note" rows="4" maxlength="2000" placeholder="書いたきっかけや、読んでほしいところ"></textarea></label>
      </fieldset>

      <datalist id="committee-list">
        <option>国連総会第1委員会（軍縮・国際安全保障）</option>
        <option>国連総会第2委員会（経済・金融）</option>
        <option>国連総会第3委員会（社会・人道・文化）</option>
        <option>国連総会第6委員会（法律）</option>
        <option>安全保障理事会</option>
        <option>経済社会理事会（ECOSOC）</option>
        <option>人権理事会</option>
        <option>General Assembly First Committee</option>
        <option>General Assembly Third Committee</option>
        <option>Security Council</option>
        <option>Human Rights Council</option>
      </datalist>
      <datalist id="phrases-pre"></datalist>
      <datalist id="phrases-op"></datalist>
    </form>

    <section class="editor-preview" aria-label="プレビュー">
      <div class="preview-sheet" id="preview" aria-live="off"></div>
      <div class="submit-panel" id="submit-panel">
        <div class="problems" id="problems" role="status"></div>
        <div class="submit-actions">
          <button type="button" class="button" id="submit-github">GitHub で投稿する</button>
          <button type="button" class="button-quiet" id="copy-yaml">YAMLをコピー</button>
          <button type="button" class="button-quiet" id="download-yaml">YAMLを保存</button>
          <button type="button" class="button-quiet danger" id="reset">書き直す</button>
        </div>
        <p class="hint" id="submit-note">入力内容はこのブラウザに自動で下書き保存されます。</p>
      </div>
    </section>
  </div>
  <script type="application/json" id="site-config">${JSON.stringify({ repo: config.repo, issueTemplate: config.issueTemplate }).replace(/</g, '\\u003c')}</script>
</div>`;
  return layout({ base, config, body, title: 'DRを投稿する', active: 'submit', scripts: ['editor.js'], bodyClass: 'wide' });
}

function guidePage(base, config) {
  const body = `<article class="prose">
  <h1>書き方と掲載まで</h1>

  <h2>掲載までの流れ</h2>
  <ol class="steps">
    <li><strong>エディタで書く。</strong><a href="${base}submit/">投稿ページ</a>のフォームに入力すると、決議案の紙面がその場で組み上がります。下書きはブラウザに自動で保存されます。</li>
    <li><strong>GitHub で投稿する。</strong>「GitHub で投稿する」を押すと、内容が入った投稿フォーム（GitHub の Issue）が開きます。そのまま送信してください。GitHub アカウントが必要です。</li>
    <li><strong>運営が確認する。</strong>形式チェックは自動で行われ、問題があれば Issue にコメントが付きます。運営が内容を確認して <code>approved</code> ラベルを付けると掲載されます。</li>
    <li><strong>文書番号がついて公開される。</strong>FDR/年/番号 の文書番号がつき、一覧に載ります。数分でサイトに反映されます。</li>
  </ol>

  <h2>決議案の形式</h2>
  <p>模擬国連でよく使われる形式に合わせています。紙面のレイアウトはサイトが整えるので、書くのは中身だけです。</p>
  <dl class="defs">
    <dt>前文 preambular clauses</dt>
    <dd>背景や問題意識を述べる部分です。英語では決まり文句（Recalling, Deeply concerned など）が斜体になり、文末はカンマです。日本語では本文のあとに「想起し、」「懸念し、」のような決まり文句が続きます。</dd>
    <dt>主文 operative clauses</dt>
    <dd>具体的な行動を求める部分で、番号が自動でつきます。英語では決まり文句（Calls upon, Requests など）に下線が引かれ、文末はセミコロン、最後の条項だけピリオドです。日本語では「要請する。」「奨励する。」のように結びます。</dd>
    <dt>サブ条項</dt>
    <dd>主文の中の項目は (a)(b)(c)…、さらにその下は (i)(ii)(iii)… になります。2段階まで書けます。</dd>
    <dt>強調</dt>
    <dd>条約名などを斜体にしたいときは <code>*アスタリスク*</code> で囲みます。</dd>
  </dl>

  <h2>投稿のお願い</h2>
  <ul>
    <li>架空の議題、ネタ、本気の政策提案、どれも歓迎します。</li>
    <li>実在の個人を傷つける内容や、差別的な内容は掲載しません。</li>
    <li>大会で実際に提出されたDRを投稿するときは、共同提出者の了承を得てください。</li>
    <li>掲載後に直したいときは、投稿した Issue にコメントしてください。</li>
  </ul>

  <h2>YAML で直接書く</h2>
  <p>エディタを使わずに、YAML ファイルで書いて投稿することもできます。項目は次のとおりです。</p>
  <pre><code>title: 決議案のタイトル
committee: 委員会名
agenda: 議題
language: ja        # ja か en
author: 投稿者名
sponsors: [日本, ケニア]
signatories: [フランス]
tags: [ネタ]
note: ひとこと
preambular:
  - text: 本文
    phrase: 想起し、
operative:
  - text: 全ての加盟国に対し、次のことを
    phrase: 要請する。
    sub:
      - text: サブ条項</code></pre>
</article>`;
  return layout({ base, config, body, title: '書き方と掲載まで', active: 'guide' });
}

function notFoundPage(base, config) {
  const body = `<article class="prose">
  <h1>このページは見つかりません</h1>
  <p>文書番号が変わったか、URL が途中で切れている可能性があります。<a href="${base}">文書一覧</a>から探してください。</p>
</article>`;
  return layout({ base, config, body, title: 'ページが見つかりません' });
}

async function write(file, content) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, content);
}

export async function build({ base: rawBase = process.env.BASE_PATH } = {}) {
  const base = normalizeBase(rawBase);
  const config = JSON.parse(await readFile(path.join(root, 'site.config.json'), 'utf8'));
  const { drs, problems } = await loadDrs();
  if (problems.length) {
    throw new Error(`DR データに問題があります:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
  }

  await rm(outDir, { recursive: true, force: true });
  await mkdir(outDir, { recursive: true });

  await write(path.join(outDir, 'index.html'), indexPage(drs, base, config));
  await write(path.join(outDir, 'submit', 'index.html'), submitPage(base, config));
  await write(path.join(outDir, 'guide', 'index.html'), guidePage(base, config));
  await write(path.join(outDir, '404.html'), notFoundPage(base, config));
  for (const dr of drs) {
    await write(path.join(outDir, 'dr', String(dr.no), 'index.html'), drPage(dr, drs, base, config));
    await write(path.join(outDir, 'dr', String(dr.no), 'dr.yaml'), dr.raw);
  }
  const index = drs.map(({ file, raw, ...d }) => ({ ...d, symbol: symbolOf(d), url: `${base}dr/${d.no}/` }));
  await write(path.join(outDir, 'drs.json'), JSON.stringify(index, null, 2));

  const assets = path.join(outDir, 'assets');
  await cp(path.join(root, 'src', 'styles.css'), path.join(assets, 'styles.css'));
  await cp(path.join(root, 'src', 'client'), assets, { recursive: true });
  await cp(path.join(root, 'src', 'lib'), path.join(assets, 'lib'), { recursive: true });
  await cp(path.join(root, 'node_modules', 'js-yaml', 'dist', 'js-yaml.mjs'), path.join(assets, 'lib', 'js-yaml.mjs'));
  await write(path.join(outDir, '.nojekyll'), '');

  return { count: drs.length, base };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  build()
    .then(({ count, base }) => console.log(`dist/ に ${count} 件のDRを書き出しました（base: ${base}）`))
    .catch((e) => {
      console.error(e.message);
      process.exit(1);
    });
}
