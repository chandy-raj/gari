// SPDX-License-Identifier: AGPL-3.0-or-later
import { createServer, type IncomingMessage } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { mcp } from './mcp.js';
import { audited } from './audit.js';
import type { Store } from './store.js';

async function readBody(request: IncomingMessage) {
  if (request.headers['content-type']?.split(';')[0] !== 'application/json')
    throw new Error('Expected JSON.');
  const parts: Buffer[] = [];
  let length = 0;
  for await (const part of request) {
    length += part.length;
    if (length > 4194304) throw new Error('Request too large.');
    parts.push(part);
  }
  return JSON.parse(Buffer.concat(parts).toString('utf8')) as unknown;
}

interface Options {
  token: string;
  port: number;
  write: boolean;
}
export function serve(db: Store, { token, port, write }: Options) {
  if (!token || token.trim().length < 32)
    throw new Error('Set GARI_TOKEN to at least 32 random characters.');
  if (!db.authorized(token)) throw Error('Authorize the token for this local profile first.');
  const label = db.agents.find(token)?.name ?? 'HTTP';
  const expected = Buffer.from('Bearer ' + token);
  const server = createServer(async (req, res) => {
    const send = (status: number, data: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(data));
    };
    try {
      const host = req.headers.host;
      const localPort = req.socket.localPort;
      if (
        req.socket.remoteAddress !== '127.0.0.1' ||
        !req.url?.startsWith('/') ||
        req.url.startsWith('//') ||
        req.headers.forwarded ||
        req.headers['x-forwarded-for'] ||
        req.headers['x-forwarded-host'] ||
        req.headers.origin !== undefined ||
        req.headers['sec-fetch-site'] !== undefined ||
        !['127.0.0.1:' + localPort, 'localhost:' + localPort].includes(host ?? '')
      ) {
        db.log('HTTP', 'connection', 0, true);
        return send(403, { error: 'Only local, non-browser clients are supported.' });
      }
      const auth = Buffer.from(req.headers.authorization ?? '');
      if (!db.authorized(token) || auth.length !== expected.length || !timingSafeEqual(auth, expected)) {
        db.log('HTTP', 'connection', 0, true);
        return send(401, { error: 'A bearer token is required.' });
      }
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      if (url.pathname === '/mcp') {
        if (req.method !== 'POST') {
          db.log(label, req.method === 'GET' ? 'GET /mcp' : 'invalid request', 0, true);
          return send(405, { error: 'Use POST.' });
        }
        let payload: unknown;
        try {
          payload = await readBody(req);
        } catch {
          db.log(label, 'invalid request', 0, true);
          return send(400, { error: 'Invalid request.' });
        }
        if (
          !payload ||
          typeof payload !== 'object' ||
          !('method' in payload) ||
          typeof payload.method !== 'string'
        ) {
          db.log(label, 'invalid request', 0, true);
          return send(400, { error: 'Invalid request.' });
        }
        const session = mcp(db, write, token);
        const transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: undefined,
          enableJsonResponse: true,
        });
        res.on('close', () => {
          void session.close();
        });
        await session.connect(audited(transport, db, token, 'HTTP client'));
        await transport.handleRequest(req, res, payload);
        return;
      }
      if (url.pathname === '/annotations' && req.method === 'GET') {
        const rows = db.search(url.searchParams.get('q') ?? '', db.agentRows(token));
        if (!db.authorized(token)) {
          db.log(label, 'GET /annotations', 0, true);
          return send(401, { error: 'Local access suspended.' });
        }
        db.log(label, 'GET /annotations', rows.length);
        return send(200, rows);
      }
      if (['/webhook', '/annotations'].includes(url.pathname) && req.method === 'POST') {
        const id = db.log(label, 'POST ' + url.pathname, 0, true);
        if (!write || !db.canWrite(token)) return send(403, { error: 'Read-only session.' });
        const body = await readBody(req);
        if (!db.authorized(token)) return send(401, { error: 'Authorize this profile again.' });
        const created = db.agentCreate(body, token);
        db.finishLog(id, 1, false);
        return send(201, created);
      }
      db.log(label, 'invalid request', 0, true);
      send(404, { error: 'Unknown route.' });
    } catch {
      if (!res.headersSent) send(400, { error: 'Invalid request or storage failure.' });
      else res.end();
    }
  });
  return server.listen(port, '127.0.0.1');
}
