// ローカル確認用: ビルドしてから dist/ を配信し、ファイルが変わったら再ビルドする。
// 使い方: npm run dev  → http://localhost:4321/
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { watch } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from './build.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const port = Number(process.env.PORT) || 4321;
const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.yaml': 'text/yaml; charset=utf-8',
};

async function rebuild() {
  try {
    const { count } = await build({ base: '/' });
    console.log(`ビルドしました（${count} 件）`);
  } catch (e) {
    console.error(e.message);
  }
}

await rebuild();
let timer;
for (const dir of ['src', 'content', 'scripts']) {
  watch(path.join(root, dir), { recursive: true }, () => {
    clearTimeout(timer);
    timer = setTimeout(rebuild, 150);
  });
}

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  let file = path.join(dist, decodeURIComponent(url.pathname));
  if (!file.startsWith(dist)) { res.writeHead(403).end(); return; }
  try {
    if ((await stat(file)).isDirectory()) file = path.join(file, 'index.html');
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' }).end(body);
  } catch {
    const body = await readFile(path.join(dist, '404.html')).catch(() => 'Not found');
    res.writeHead(404, { 'content-type': types['.html'] }).end(body);
  }
}).listen(port, () => console.log(`http://localhost:${port}/ で確認できます`));
