import assert from 'node:assert/strict';
import test from 'node:test';
import { ingressRequest, relayBoard } from './boundary.mjs';

const relay = 'http://video-editor-board.internal';
const host = 'video-editor-demo.agenticos.hk';

test('relay permits only the exact board operations and forwards a limited header set', async () => {
  let forwarded;
  const fake = async (request) => { forwarded = request; return new Response('ok', { status: 200 }); };
  const request = new Request(`${relay}/api/video-editor/session`, { method: 'POST', headers: { authorization: 'Bearer token', 'content-type': 'application/json', origin: 'https://evil.example', cookie: 'secret', 'x-forwarded-host': 'evil.example' }, body: '{}' });
  assert.equal((await relayBoard(request, fake)).status, 200);
  assert.equal(forwarded.url, 'https://demo-company.cadencecloud.app/api/video-editor/session');
  assert.equal(forwarded.redirect, 'manual');
  assert.equal(forwarded.headers.get('origin'), `https://${host}`);
  assert.equal(forwarded.headers.get('authorization'), 'Bearer token');
  assert.equal(forwarded.headers.get('cookie'), null);
  assert.equal(forwarded.headers.get('x-forwarded-host'), null);
  for (const [path, method] of [['/api/video-editor/session', 'GET'], ['/api/video-editor/revision', 'GET'], ['/api/video-editor/revision', 'PUT'], [`/api/video-editor/blobs/${'a'.repeat(64)}`, 'GET'], [`/api/video-editor/blobs/${'a'.repeat(64)}`, 'PUT']]) {
    assert.equal((await relayBoard(new Request(relay + path, { method }), fake)).status, 200);
  }
  for (const [url, method] of [[relay + '/api/video-editor/session', 'PUT'], [relay + '/api/video-editor/revision?q=1', 'GET'], [relay + '/api/video-editor/blobs/' + 'A'.repeat(64), 'GET'], [relay + '/api/video-editor/blobs/' + 'a'.repeat(63), 'GET'], ['http://other.internal/api/video-editor/session', 'GET'], ['https://video-editor-board.internal/api/video-editor/session', 'GET']]) {
    assert.equal((await relayBoard(new Request(url, { method }), () => { throw new Error('must not forward'); })).status, 403);
  }
  assert.equal((await relayBoard(new Request(relay + '/api/video-editor/session'), async () => new Response(null, { status: 302, headers: { location: 'https://evil.example' } }))).status, 502);
});

test('ingress requires the exact host and removes forwarding headers', () => {
  const req = new Request(`https://${host}/launch`, { headers: { host, cookie: 'session=1', origin: `https://${host}`, forwarded: 'for=evil', 'x-forwarded-host': 'evil', 'cf-connecting-ip': '1.2.3.4' } });
  const safe = ingressRequest(req);
  assert.equal(safe.headers.get('host'), host);
  assert.equal(safe.headers.get('cookie'), 'session=1');
  assert.equal(safe.headers.get('origin'), `https://${host}`);
  for (const header of ['forwarded', 'x-forwarded-host', 'cf-connecting-ip']) assert.equal(safe.headers.get(header), null);
  assert.equal(ingressRequest(new Request(`https://${host}/`, { headers: { host: 'evil.example' } })), null);
  assert.equal(ingressRequest(new Request('https://evil.example/', { headers: { host } })), null);
});
