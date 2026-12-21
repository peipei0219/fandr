// GitHub Issue で投稿された DR を検証・取り込みする（GitHub Actions から呼ぶ）。
//
//   node scripts/ingest.mjs check    投稿内容を検証し、結果コメントを ingest-comment.md に書く
//   node scripts/ingest.mjs publish  検証して content/drs/NNNN.yaml を作る
//
// Issue の内容は GITHUB_EVENT_PATH のイベント JSON から読む（シェルに展開しない）。
// 結果は GITHUB_OUTPUT に ok / no / file として書き出す。
import { readFile, readdir, writeFile, appendFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { load, dump, CORE_SCHEMA } from 'js-yaml';
import { validateDr, compact } from '../src/lib/validate.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const drDir = path.join(root, 'content', 'drs');

// Issue 本文から DR の YAML を取り出す。
// Issue フォーム（render: yaml）は ```yaml ... ``` のコードブロックとして本文に入る。
export function extractYaml(body) {
  const text = String(body || '').replace(/\r\n/g, '\n');
  const section = /###\s*DR本文\s*\n([\s\S]*?)(?=\n###\s|$)/.exec(text);
  const scope = section ? section[1] : text;
  const fence = /```(?:ya?ml)?[^\n]*\n([\s\S]*?)\n```/.exec(scope);
  if (fence) return fence[1];
  return scope.trim();
}

export function parseSubmission(body) {
  const yaml = extractYaml(body);
  if (!yaml || yaml === '_No response_') {
    return { ok: false, errors: ['DR本文が空です。エディタの「GitHub で投稿する」か「YAMLをコピー」で作った内容を貼り付けてください。'], value: {} };
  }
  let data;
  try {
    data = load(yaml, { schema: CORE_SCHEMA });
  } catch (e) {
    return { ok: false, errors: [`YAML として読み込めませんでした: ${e.reason || e.message}`], value: {} };
  }
  return validateDr(data);
}

export async function nextNumber(dir = drDir) {
  const files = (await readdir(dir)).filter((f) => /\.ya?ml$/.test(f));
  let max = 0;
  for (const f of files) {
    const data = load(await readFile(path.join(dir, f), 'utf8'), { schema: CORE_SCHEMA });
    if (Number.isInteger(data?.no)) max = Math.max(max, data.no);
  }
  return max + 1;
}

export function todayInTokyo(now = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' }).format(now);
}

export function toStoredYaml(value, { no, date, issue }) {
  return dump(compact({ ...value, no, date, issue }), { schema: CORE_SCHEMA, lineWidth: -1, noRefs: true, quotingType: "'" });
}

function commentFor(result) {
  if (result.ok) {
    return [
      '形式チェックを通りました。運営が内容を確認して `approved` ラベルを付けると、サイトに掲載されます。',
      '',
      `- タイトル: ${result.value.title}`,
      `- 委員会: ${result.value.committee}`,
      `- 前文 ${result.value.preambular.length} 個、主文 ${result.value.operative.length} 個`,
    ].join('\n');
  }
  return [
    '形式チェックで直すところが見つかりました。この Issue を編集して直すと、もう一度チェックします。',
    '',
    ...result.errors.map((e) => `- ${e}`),
  ].join('\n');
}

async function setOutput(values) {
  const file = process.env.GITHUB_OUTPUT;
  const lines = Object.entries(values).map(([k, v]) => `${k}=${v}`).join('\n');
  if (file) await appendFile(file, `${lines}\n`);
  else console.log(lines);
}

async function main() {
  const mode = process.argv[2];
  const eventPath = process.env.GITHUB_EVENT_PATH;
  if (!eventPath || !['check', 'publish'].includes(mode)) {
    console.error('使い方: GITHUB_EVENT_PATH=event.json node scripts/ingest.mjs check|publish');
    process.exit(2);
  }
  const event = JSON.parse(await readFile(eventPath, 'utf8'));
  const issue = event.issue;
  const result = parseSubmission(issue?.body);

  if (mode === 'check') {
    await writeFile(path.join(root, 'ingest-comment.md'), `${commentFor(result)}\n`);
    await setOutput({ ok: result.ok });
    return;
  }

  if (!result.ok) {
    await writeFile(path.join(root, 'ingest-comment.md'), `${commentFor(result)}\n`);
    await setOutput({ ok: false });
    return;
  }
  const no = await nextNumber();
  const date = todayInTokyo();
  const file = path.join('content', 'drs', `${String(no).padStart(4, '0')}.yaml`);
  await writeFile(path.join(root, file), toStoredYaml(result.value, { no, date, issue: issue.number }));
  const year = date.slice(0, 4);
  await writeFile(
    path.join(root, 'ingest-comment.md'),
    `掲載しました。文書番号は **FDR/${year}/${no}** です。数分後にサイトに反映されます。\n`,
  );
  await setOutput({ ok: true, no, file });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
