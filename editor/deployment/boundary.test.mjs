import assert from 'node:assert/strict';
import test from 'node:test';
import { routeRequest, relayBoard } from './boundary.mjs';

test('relay forwards only scoped board operations without ambient credentials', async () => {
  let forwarded;
  const fetchImpl = async request => { forwarded = request; return new Response('ok'); };
  const headers = { 'x-editor-board-origin': 'https://tenant.example', authorization: 'Bearer token', cookie: 'secret' };
  assert.equal((await relayBoard(new Request('http://video-editor-board.internal/api/video-editor/session', { headers }), fetchImpl)).status, 200);
  assert.equal(forwarded.url, 'https://tenant.example/api/video-editor/session');
  assert.equal(forwarded.headers.get('authorization'), 'Bearer token');
  assert.equal(forwarded.headers.get('cookie'), null);
  assert.equal((await relayBoard(new Request('http://video-editor-board.internal/api/video-editor/session', { method: 'POST', headers }), fetchImpl)).status, 403);
  assert.equal((await relayBoard(new Request('http://video-editor-board.internal/api/video-editor/session', { headers: { ...headers, 'x-editor-board-origin': 'https://evil.example/path' } }), fetchImpl)).status, 403);
});

test('private routing selects a workspace and carries trusted placement', async () => {
  let selected, forwarded;
  const env = { EDITOR_CONTAINER: { getByName(name) { selected = name; return { fetch(request) { forwarded = request; return new Response('ok'); } }; } } };
  const grant = { workspace: 'ws-a', board_origin: 'https://tenant.example', export_mp4: true };
  assert.equal((await routeRequest(new Request('https://video-editor-runtime.internal/open', { method: 'POST', body: JSON.stringify(grant) }), env)).status, 200);
  assert.equal(selected, 'ws-a');
  assert.equal(forwarded.headers.get('x-editor-board-origin'), grant.board_origin);
  assert.equal(forwarded.headers.get('x-editor-export-enabled'), 'true');
  const headers = { 'x-editor-workspace': 'ws-b', 'x-editor-board-origin': grant.board_origin, 'x-editor-export-enabled': 'true' };
  assert.equal((await routeRequest(new Request('https://video-editor-runtime.internal/health', { headers }), env)).status, 204);
  assert.equal((await routeRequest(new Request('https://video-editor-runtime.internal/health'), env)).status, 503);
  assert.equal((await routeRequest(new Request(`https://video-editor-runtime.internal/runtime/${'a'.repeat(48)}/frame`, { headers }), env)).status, 200);
  assert.equal(selected, 'ws-b');
  assert.equal(forwarded.headers.get('x-editor-export-enabled'), null);
  assert.equal((await routeRequest(new Request('https://other.example/open', { method: 'POST', body: JSON.stringify(grant) }), env)).status, 404);
  assert.equal((await routeRequest(new Request(`https://video-editor-runtime.internal/runtime/${'a'.repeat(48)}/frame`), env)).status, 400);
});
