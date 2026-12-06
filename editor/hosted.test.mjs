import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { createHostedEditor } from './hosted.mjs';

const origin = 'http://127.0.0.1:34891';
const boardOrigin = 'http://127.0.0.1:34892';
const service = 'a'.repeat(64);
const token = 'b'.repeat(64);
const code = 'c'.repeat(64);

function fixture(t) {
  let revision = null;
  let revoked = false;
  const blobs = new Map();
  const fetchImpl = async (url, init = {}) => {
    const path = new URL(url).pathname;
    const method = init.method || 'GET';
    if (path.endsWith('/session') && method === 'POST') {
      assert.equal(init.headers.authorization, `Bearer ${service}`);
      assert.equal(init.headers.origin, origin);
      assert.deepEqual(JSON.parse(init.body), { code });
      return Response.json({ session: token, expires_at: Math.floor(Date.now() / 1000) + 300, workspace: 'ws', project: { id: 'p', title: 'Project', aspect: '9:16', scenes: [{ id: 's', hook: '<script>', caption: 'Hello & goodbye', duration_ds: 15 }] } });
    }
    assert.equal(init.headers.authorization, `Bearer ${token}`);
    if (path.endsWith('/session')) return new Response(null, { status: revoked ? 401 : 204 });
    if (path.endsWith('/revision') && method === 'GET') return revision ? Response.json(revision) : new Response(null, { status: 404 });
    if (path.endsWith('/revision') && method === 'PUT') {
      if (init.headers['if-match'] !== `"${revision?.revision || '0'}"`) return new Response(null, { status: 409 });
      revision = { revision: String(Number(revision?.revision || 0) + 1), files: JSON.parse(init.body).files };
      return Response.json(revision);
    }
    const hash = path.split('/').pop();
    if (method === 'PUT') {
      assert.equal(Number(init.headers['content-length']), init.body.length);
      assert.equal(createHash('sha256').update(init.body).digest('hex'), hash);
      blobs.set(hash, Buffer.from(init.body));
      return new Response(null, { status: 204 });
    }
    const bytes = blobs.get(hash);
    return new Response(bytes, { headers: { 'content-length': String(bytes.length) } });
  };
  const app = createHostedEditor({ editorOrigin: origin, boardOrigin, serviceSecret: service, fetchImpl });
  t.after(() => app.close());
  const request = (path, init = {}) => app.fetch(new Request(origin + path, { ...init, headers: { host: '127.0.0.1:34891', ...init.headers } }));
  const launch = async () => {
    const response = await request('/launch', { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify({ code }) });
    assert.equal(response.status, 200);
    assert.match(response.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
    const { path } = await response.json();
    const id = path.split('/')[2];
    return { id, path, cookie: response.headers.get('set-cookie').split(';')[0], file: `/api/projects/${id}/files/compositions/scene-1.html` };
  };
  return { request, launch, revoke: () => { revoked = true; } };
}

test('hosted saves restore canonical files, reject stale sessions and revoke access', async (t) => {
  const { request, launch, revoke } = fixture(t);
  assert.equal((await request('/api/projects')).status, 401);
  assert.equal((await request('/launch', { method: 'POST', headers: { origin: 'https://evil.example', 'content-type': 'application/json' }, body: '{}' })).status, 403);
  const first = await launch();
  assert.equal((await request(first.path, { headers: { cookie: first.cookie } })).status, 200);
  const second = await launch();
  assert.equal((await request(second.file, { headers: { cookie: first.cookie } })).status, 401);
  assert.equal((await request(`/api/projects/${second.id}/preview/~${'a'.repeat(43)}/index.html`, { headers: { 'sec-fetch-site': 'cross-site' } })).status, 404);
  const both = `${first.cookie}; ${second.cookie}`;
  const projects = await request('/api/projects', { headers: { cookie: both, 'x-video-editor-scope': first.id } });
  assert.deepEqual(await projects.json(), { projects: [{ id: first.id, title: 'Project' }] });
  const read = ({ file, cookie }) => request(file, { headers: { cookie } });
  const initial = await (await read(first)).json();
  assert.match(initial.content, /&lt;script&gt;/);
  assert.match(initial.content, /Hello &amp; goodbye/);
  const save = ({ file, cookie }, content, version) => request(file, { method: 'PUT', headers: { cookie, origin, 'content-type': 'text/plain', 'if-match': version }, body: content });
  const edited = initial.content.replace('goodbye', 'world');
  assert.equal((await save(first, edited, initial.version)).status, 200);
  const stale = await (await read(second)).json();
  assert.equal((await save(second, stale.content + ' ', stale.version)).status, 409);
  assert.equal((await read(second)).status, 401);
  const third = await launch();
  assert.equal((await (await read(third)).json()).content, edited);
  revoke();
  assert.equal((await read(third)).status, 401);
});


test('HTTPS sessions use host-only secure cookies and reject unsafe manifests', async (t) => {
  let unsafe = false;
  const app = createHostedEditor({
    editorOrigin: 'https://editor.example', boardOrigin: 'https://board.example', serviceSecret: service,
    fetchImpl: async (url, init) => {
      if (init.method === 'POST') return Response.json({ session: token, expires_at: Math.floor(Date.now() / 1000) + 300, workspace: 'ws', project: { id: 'p', title: 'Project', aspect: '1:1', scenes: [] } });
      if (unsafe) return Response.json({ revision: '1', files: [{ path: '../index.html', sha256: 'a'.repeat(64), size: 1 }] });
      return new Response(null, { status: 404 });
    },
  });
  t.after(() => app.close());
  const launch = () => app.fetch(new Request('https://editor.example/launch', { method: 'POST', headers: { host: 'editor.example', origin: 'https://editor.example', 'content-type': 'application/json' }, body: JSON.stringify({ code }) }));
  const response = await launch();
  assert.equal(response.status, 200);
  assert.match(response.headers.get('set-cookie'), /^__Host-video-studio-[a-f0-9]{48}=[a-f0-9]{64}; Path=\/; HttpOnly; SameSite=Strict; Max-Age=\d+; Secure$/);
  unsafe = true;
  assert.equal((await launch()).status, 502);
});

test('demo relay changes only the board transport and rejects other origins', async (t) => {
  const options = { editorOrigin: 'https://video-editor-demo.agenticos.hk', boardOrigin: 'https://demo-company.cadencecloud.app', serviceSecret: service, boardRelay: true };
  assert.throws(() => createHostedEditor({ ...options, boardOrigin: 'https://other.example' }), /Invalid board relay/);
  let called;
  const app = createHostedEditor({ ...options, fetchImpl: async (url, init) => {
    called = { url, init };
    return new Response(null, { status: 401 });
  } });
  t.after(() => app.close());
  const response = await app.fetch(new Request(`${options.editorOrigin}/launch`, { method: 'POST', headers: { host: 'video-editor-demo.agenticos.hk', origin: options.editorOrigin, 'content-type': 'application/json' }, body: JSON.stringify({ code }) }));
  assert.equal(response.status, 401);
  assert.equal(called.url, 'http://video-editor-board.internal/api/video-editor/session');
  assert.equal(called.init.redirect, 'error');
});