import { createUsageView, normalizeUsage } from './usage.js';

export const assetFiles = [
  ['/', 'index.html', 'text/html'],
  ['/styles.css', 'styles.css', 'text/css'],
  ['/app.js', 'app.js', 'text/javascript'],
];

export function createHandler(input, files) {
  const usage = normalizeUsage(input);
  const assets = new Map(assetFiles.map(([route, file, type]) => [
    route, { body: files[file], type },
  ]));

  return request => {
    const send = (status, body, type = 'application/json', headers = {}) => new Response(
      request.method === 'HEAD' ? null : body,
      {
        status,
        headers: {
          'Content-Type': `${type}; charset=utf-8`,
          'X-Content-Type-Options': 'nosniff',
          ...headers,
        },
      },
    );

    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return send(405, JSON.stringify({ error: 'Method not allowed.' }), 'application/json', { Allow: 'GET, HEAD' });
    }

    let url;
    try {
      url = new URL(request.url, 'http://localhost');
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
  };
}
