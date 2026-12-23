// Serves docs/ under the same subpath as the published site. Used by the parity check and the browser tests.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT } from './lib.mjs';

export const BASE = '/mowred-water-assistant/';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.woff2': 'font/woff2' };
const DOCS = path.join(ROOT, 'docs');
// GitHub Pages cannot set response headers on a worker script, so this worker CSP is enforced in
// local serving and tests; the worker's fetch guard and the pinned page CSP are the Pages controls.
export const WORKER_CSP = "default-src 'none'; script-src 'self' blob: 'wasm-unsafe-eval'; worker-src 'none'; connect-src 'self' https://cdn.jsdelivr.net https://huggingface.co https://*.hf.co https://*.huggingface.co";

export function serve(port = 0) {
  const server = http.createServer(async (req, res) => {
    const { pathname } = new URL(req.url, 'http://localhost');
    const file = path.join(DOCS, decodeURIComponent(pathname.slice(BASE.length)) || 'index.html');
    try {
      if (!pathname.startsWith(BASE) || !(file + path.sep).startsWith(DOCS + path.sep)) throw new Error('outside docs');
      const body = await fs.readFile(file);
      const ext = path.extname(file);
      const type = TYPES[ext] ?? 'text/plain';
      const headers = { 'content-type': ext === '.wasm' ? type : `${type}; charset=utf-8`, 'cache-control': 'no-store' };
      if (file === path.join(DOCS, 'ui', 'model-worker.mjs')) headers['content-security-policy'] = WORKER_CSP;
      res.writeHead(200, headers);
      res.end(body);
    } catch {
      res.writeHead(404);
      res.end('Not found');
    }
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}${BASE}` })));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { url } = await serve(Number(process.argv[2] ?? 8080));
  console.log(url);
}
