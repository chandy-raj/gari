// SPDX-License-Identifier: AGPL-3.0-or-later
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { once } from 'node:events';

const mime = {
  '.woff2': 'font/woff2',
  '.gif': 'image/gif',
  '.png': 'image/png',
  '.html': 'text/html; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.xml': 'application/xml',
  '.txt': 'text/plain; charset=utf-8',
};
export async function preview() {
  const root = resolve('dist');
  const server = createServer(async (req, res) => {
    try {
      const path = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
      if (!path.startsWith('/gari/') && path !== '/robots.txt') throw Error();
      const file = resolve(root, path === '/robots.txt' ? 'robots.txt' : path.slice(6) || 'index.html');
      if (!file.startsWith(root + sep)) throw Error();
      const data = await readFile(file);
      res.setHeader('content-type', mime[extname(file)] || 'application/octet-stream');
      res.end(data);
    } catch {
      res.writeHead(404).end();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  return { origin, url: origin + '/gari/', close: () => new Promise((resolve) => server.close(resolve)) };
}
