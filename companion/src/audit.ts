// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import type { RequestId } from '@modelcontextprotocol/sdk/types.js';
import type { Store } from './store.js';

const methods = new Set([
  'initialize',
  'ping',
  'tools/list',
  'resources/list',
  'resources/read',
  'resources/templates/list',
  'prompts/list',
  'prompts/get',
  'completion/complete',
  'logging/setLevel',
]);
const tools = new Set([
  'search_annotations',
  'get_page_annotations',
  'get_book_highlights',
  'list_tags',
  'list_collections',
  'get_recent',
  'create_annotation',
  'export_markdown',
]);
function methodName(method: string, name: unknown) {
  if (method === 'tools/call') return typeof name === 'string' && tools.has(name) ? name : 'unknown tool';
  return methods.has(method) ? method : 'other request';
}

// Observe the SDK transport, so rejected calls, schema errors and resource discovery are audited too.
// Keep only the method, client name, timestamp and outcome. Never log arguments or response bodies.
export function audited(transport: Transport, db: Store, token: string, fallback: string): Transport {
  const paired = db.agents.find(token);
  let client = paired?.name ?? fallback;
  const pending = new Map<RequestId, { id: number; tool: string }>();
  const wrapper: Transport = {
    async start() {
      transport.onclose = () => wrapper.onclose?.();
      transport.onerror = (error) => {
        db.log(client, 'invalid request', 0, true);
        wrapper.onerror?.(error);
      };
      transport.onmessage = (message, extra) => {
        if ('method' in message && 'id' in message) {
          const params = message.params as { clientInfo?: { name?: unknown }; name?: unknown } | undefined;
          const name = params?.clientInfo?.name;
          if (
            !paired &&
            message.method === 'initialize' &&
            typeof name === 'string' &&
            /^[\w .-]{1,60}$/.test(name) &&
            !name.includes(token) &&
            !/gari_v2_|[a-f0-9]{32}/i.test(name)
          )
            client = name;
          const id = db.log(client, methodName(message.method, params?.name), 0, true);
          if (!db.authorized(token)) {
            void transport.send({
              jsonrpc: '2.0',
              id: message.id,
              error: { code: -32001, message: 'Pair this local client again.' },
            });
            return;
          }
          pending.set(message.id, { id, tool: methodName(message.method, params?.name) });
        }
        wrapper.onmessage?.(message, extra);
      };
      await transport.start();
    },
    async send(message, options) {
      if ('id' in message && message.id !== undefined && !('method' in message)) {
        // A lock or token rotation may have happened while the SDK was processing the request.
        if (!db.authorized(token)) {
          pending.delete(message.id);
          return transport.send(
            { jsonrpc: '2.0', id: message.id, error: { code: -32001, message: 'Local access suspended.' } },
            options,
          );
        }
        const request = pending.get(message.id);
        if (request) {
          const { id, tool } = request;
          const result = 'result' in message ? message.result : undefined;
          const array = result?.tools ?? result?.resources ?? result?.resourceTemplates;
          const count = result?._meta?.['gari/returned'];
          db.finishLog(
            id,
            typeof count === 'number' ? count : Array.isArray(array) ? array.length : 0,
            !result || !!result.isError,
          );
          pending.delete(message.id);
          if (
            paired &&
            result &&
            !result.isError &&
            typeof count === 'number' &&
            ((tools.has(tool) && tool !== 'create_annotation') || tool === 'resources/read')
          ) {
            await transport.send(message, options);
            db.agents.recordRead(token, count);
            return;
          }
        }
      }
      return transport.send(message, options);
    },
    close: () => transport.close(),
    setProtocolVersion: (version) => transport.setProtocolVersion?.(version),
  };
  return wrapper;
}
