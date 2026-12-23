// ローカル確認用サーバー。site/ を配信し、Apps Script の代わりに /api を用意する。
//
//   npm run dev                      → http://localhost:4321/ （架空の名簿 test/fixtures/roster.json を使う）
//   ROSTER_FILE=名簿.json npm run dev → 別の名簿 JSON（{ "values": [[...], ...] }）で確認する
//
// 送られたメッセージは保存せず、ターミナルに件数だけ表示する。
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gas, fixture } from '../test/gas.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const siteDir = path.join(root, 'site');
const port = Number(process.env.PORT) || 4321;
const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
};

async function rosterValues() {
  if (!process.env.ROSTER_FILE) return fixture.values;
  return JSON.parse(await readFile(process.env.ROSTER_FILE, 'utf8')).values;
}

function sendJson(res, obj) {
  res.writeHead(200, { 'content-type': types['.json'] }).end(JSON.stringify(obj));
}

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');

  if (url.pathname === '/api') {
    const recipients = gas.parseRoster(await rosterValues());
    if (req.method === 'GET') return sendJson(res, { ok: true, recipients });
    let body = '';
    for await (const chunk of req) body += chunk;
    let parsed = null;
    try { parsed = JSON.parse(body); } catch { /* 下で検証エラーになる */ }
    const result = gas.normalizeSubmission(parsed, recipients);
    if (result.ok) console.log(`メッセージを受け取りました: ${result.rows.length} 件`);
    return sendJson(res, result.ok ? { ok: true, count: result.rows.length } : result);
  }

  // config.js だけは送信先を /api に差し替えて返す
  if (url.pathname === '/config.js') {
    const src = await readFile(path.join(siteDir, 'config.js'), 'utf8');
    res.writeHead(200, { 'content-type': types['.js'] }).end(src.replace(/endpoint: '[^']*'/, "endpoint: '/api'"));
    return;
  }

  let file = path.join(siteDir, decodeURIComponent(url.pathname));
  if (!file.startsWith(siteDir)) { res.writeHead(403).end(); return; }
  try {
    if ((await stat(file)).isDirectory()) file = path.join(file, 'index.html');
    res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' }).end(await readFile(file));
  } catch {
    res.writeHead(404).end('Not found');
  }
}).listen(port, () => console.log(`http://localhost:${port}/ で確認できます`));
