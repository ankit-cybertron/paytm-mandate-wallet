// Local live demo server (no deps): serves web/ static + real /api/*
// through the same Worker entry used on Cloudflare. SIMULATED money only.
// Run:  node worker/dev-server.mjs        (PORT env, default 8787)
// Then: http://127.0.0.1:8787/           (site; /export etc. SPA-fallback)
//       curl http://127.0.0.1:8787/api/health
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import worker from './src/index.js';

const WEB_DIR = fileURLToPath(new URL('../web/', import.meta.url));
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon', '.pdf': 'application/pdf', '.woff2': 'font/woff2',
};
// ASSETS-binding stand-in backed by web/ on disk (same contract as Cloudflare).
const ASSETS = {
  async fetch(request) {
    const { pathname } = new URL(request.url);
    const rel = normalize(decodeURIComponent(pathname)).replace(/^(\.\.[/\\])+/, '');
    const file = join(WEB_DIR, rel === '/' || rel === '.' ? 'index.html' : rel);
    if (!file.startsWith(WEB_DIR)) return new Response('Forbidden', { status: 403 });
    try {
      const data = await readFile(file);
      return new Response(data, { headers: { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' } });
    } catch {
      return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain' } });
    }
  },
};
const env = { ...process.env, ASSETS }; // integration keys via shell env (see worker/.env.example)

const server = createServer(async (req, res) => {
  try {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    const request = new Request(`http://${req.headers.host ?? '127.0.0.1'}${req.url}`, {
      method: req.method,
      headers: req.headers,
      body: ['GET', 'HEAD'].includes(req.method) || body.length === 0 ? undefined : body,
    });
    const response = await worker.fetch(request, env);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch (e) {
    res.writeHead(500, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: false, error: { code: 'DEV_SERVER_ERROR', message: String(e) } }));
  }
});
const port = parseInt(process.env.PORT ?? '8787', 10);
server.listen(port, '127.0.0.1', () => {
  console.log(`Mandate Wallet live demo (SIMULATED): http://127.0.0.1:${port}/  API: http://127.0.0.1:${port}/api/health`);
});
