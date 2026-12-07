import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { registerHooks } from 'node:module';
import test from 'node:test';

const workerPlatform = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'cloudflare:workers') {
      return { shortCircuit: true, url: 'data:text/javascript,export class DurableObject { constructor(ctx) { this.ctx = ctx; } } export class WorkerEntrypoint {}' };
    }
    return nextResolve(specifier, context);
  },
});
const { EditorContainer } = await import('./worker.mjs');
workerPlatform.deregister();

test('a slow cold launch and a resumed object serve the same warm HTTP container', async (t) => {
  let probes = 0;
  const now = Date.now.bind(Date);
  let elapsed = 0;
  t.mock.method(Date, 'now', () => now() + elapsed);
  const server = createServer(async (request, response) => {
    if (request.url === '/health') {
      if (++probes === 1) {
        elapsed = 49_000; // Cloudflare took this long to provision the live canary.
        response.writeHead(503).end();
      } else {
        response.writeHead(204).end();
      }
      return;
    }
    let body = '';
    for await (const part of request) body += part;
    response.writeHead(201, { 'content-type': 'application/json' }).end(JSON.stringify({
      method: request.method, path: request.url, host: request.headers.host,
      workspace: request.headers['x-editor-workspace'], body,
    }));
  });
  server.listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  const address = `127.0.0.1:${server.address().port}`;
  let starts = 0;
  let inactivityMs = 0;
  const container = {
    running: false,
    images: { base: 'test-image' },
    async interceptOutboundHttp() {},
    start({ enableInternet }) {
      assert.equal(enableInternet, false);
      starts++;
      this.running = true;
    },
    async setInactivityTimeout(ms) {
      inactivityMs = ms;
    },
    getTcpPort(port) {
      assert.equal(port, 8080);
      assert(inactivityMs >= 5 * 60_000, 'the editor must survive a normal editing pause');
      return { fetch(input, init) {
        const request = new Request(input, init);
        const url = new URL(request.url);
        url.host = address; // Preserve the scheme to exercise the real socket.
        return fetch(new Request(url, request));
      } };
    },
  };
  const ctx = { container, exports: { BoardRelay: {} } };
  const object = new EditorContainer(ctx);
  const makeRequest = (body) => new Request('https://video-editor-runtime.internal/open?fixture=1', {
    method: 'POST', headers: { host: 'video-editor-runtime.internal', 'x-editor-workspace': 'ws-fixture' }, body,
  });
  const result = await Promise.all(['first', 'second'].map((body) => object.fetch(makeRequest(body))));
  for (const [index, reply] of result.entries()) {
    assert.equal(reply.status, 201);
    assert.deepEqual(await reply.json(), {
      method: 'POST', path: '/open?fixture=1', host: address,
      workspace: 'ws-fixture', body: index === 0 ? 'first' : 'second',
    });
  }
  assert.equal(probes, 2);
  inactivityMs = 0; // Cloudflare gives a restarted Durable Object no timeout.
  const resumed = new EditorContainer(ctx);
  const reply = await resumed.fetch(makeRequest('after a pause'));
  assert.equal(reply.status, 201);
  assert.equal((await reply.json()).body, 'after a pause');
  assert.equal(starts, 1);
});
