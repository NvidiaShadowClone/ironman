// Zero-dependency static server: node tools/serve.mjs [port]
import http from 'node:http'; import { readFile } from 'node:fs/promises'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), port = +process.argv[2] || 8080;
const T = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png', '.json': 'application/json' };
http.createServer(async (q, s) => {
  const f = path.join(root, decodeURIComponent(new URL(q.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
  if (f !== root && !f.startsWith(root + path.sep)) { s.writeHead(403).end(); return; }
  try { const b = await readFile(f); s.writeHead(200, { 'content-type': T[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-cache' }).end(b); } catch { s.writeHead(404).end('not found'); }
}).listen(port, '127.0.0.1', () => console.log(`ARC running at http://localhost:${port}`));
