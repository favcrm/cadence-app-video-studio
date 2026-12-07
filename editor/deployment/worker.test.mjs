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

test('a cold launch waits for HTTP readiness and streams the launch to the container', async (t) => {
  let probes = 0;
  const server = createServer(async (request, response) => {
    if (request.url === '/health') {
      response.writeHead(++probes === 1 ? 503 : 204).end();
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
  const container = {
    running: false,
    images: { base: 'test-image' },
    async interceptOutboundHttp() {},
    start({ enableInternet }) {
      assert.equal(enableInternet, false);
      starts++;
      this.running = true;
    },
    getTcpPort(port) {
      assert.equal(port, 8080);
      return { fetch(input, init) {
        const request = new Request(input, init);
        const url = new URL(request.url);
        url.host = address; // Preserve the scheme to exercise the real socket.
        return fetch(new Request(url, request));
      } };
    },
  };
  const object = new EditorContainer({ container, exports: { BoardRelay: {} } });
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
  assert.equal(starts, 1);
});
