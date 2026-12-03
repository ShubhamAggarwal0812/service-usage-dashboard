import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { assetFiles, createHandler } from './handler.js';

const input = JSON.parse(await readFile(new URL('./data/service-usage.json', import.meta.url), 'utf8'));
const files = Object.fromEntries(await Promise.all(assetFiles.map(async ([, file]) => [
  file, await readFile(new URL(`./public/${file}`, import.meta.url), 'utf8'),
])));
const handle = createHandler(input, files);

export function createApp() {
  return createServer(async (req, res) => {
    try {
      const response = handle(req);
      const body = response.body ? Buffer.from(await response.arrayBuffer()) : undefined;
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(body);
    } catch (error) {
      console.error(error);
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'Could not load service usage.' }));
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  createApp().listen(Number(process.env.PORT || 3000), '127.0.0.1', function () {
    console.log(`Local dashboard: http://127.0.0.1:${this.address().port}`);
  });
}
