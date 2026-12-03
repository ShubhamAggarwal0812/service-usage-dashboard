import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createUsageView, normalizeUsage } from './usage.js';

const input = JSON.parse(await readFile(new URL('./data/service-usage.json', import.meta.url), 'utf8'));
const usage = normalizeUsage(input);
const assets = new Map(await Promise.all([
  ['/', 'index.html', 'text/html'],
  ['/styles.css', 'styles.css', 'text/css'],
  ['/app.js', 'app.js', 'text/javascript'],
].map(async ([route, file, type]) => [
  route, { body: await readFile(new URL(`./public/${file}`, import.meta.url)), type },
])));

export function createApp() {
  return createServer((req, res) => {
    const send = (code, body, type = 'application/json') => {
      res.writeHead(code, { 'Content-Type': `${type}; charset=utf-8`, 'X-Content-Type-Options': 'nosniff' });
      res.end(req.method === 'HEAD' ? undefined : body);
    };
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.setHeader('Allow', 'GET, HEAD');
      return send(405, JSON.stringify({ error: 'Method not allowed.' }));
    }

    let url;
    try {
      url = new URL(req.url, 'http://localhost');
    } catch {
      return send(400, JSON.stringify({ error: 'Invalid URL.' }));
    }
    if (url.pathname === '/api/usage') {
      try {
        const view = createUsageView(usage, Object.fromEntries(url.searchParams));
        return send(200, JSON.stringify(view));
      } catch (error) {
        if (error instanceof RangeError) return send(400, JSON.stringify({ error: error.message }));
        console.error(error);
        return send(500, JSON.stringify({ error: 'Could not load service usage.' }));
      }
    }

    const asset = assets.get(url.pathname);
    if (asset) return send(200, asset.body, asset.type);
    return send(404, JSON.stringify({ error: 'Not found.' }));
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  createApp().listen(Number(process.env.PORT || 3000), '127.0.0.1', function () {
    console.log(`Local dashboard: http://127.0.0.1:${this.address().port}`);
  });
}
