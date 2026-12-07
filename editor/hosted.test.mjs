import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { createHostedEditor } from './hosted.mjs';

const origin = 'https://video-editor-runtime.internal';
const boardOrigin = 'https://board.example';
const token = 'b'.repeat(64);
const placement = { 'x-editor-workspace': 'ws', 'x-editor-board-origin': boardOrigin };

function fixture(t) {
  let revision = null;
  let revoked = false;
  const blobs = new Map();
  const fetchImpl = async (url, init = {}) => {
    const path = new URL(url).pathname;
    const method = init.method || 'GET';
    assert.equal(new URL(url).origin, boardOrigin);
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
  const app = createHostedEditor({ fetchImpl });
  t.after(() => app.close());
  const request = (path, init = {}) => app.fetch(new Request(origin + path, { ...init, headers: { ...placement, ...init.headers } }));
  const launch = async () => {
    const grant = { board_origin: boardOrigin, session: token, expires_at: Math.floor(Date.now() / 1000) + 300, workspace: 'ws', project: { id: 'p', title: 'Project', aspect: '9:16', scenes: [{ id: 's', hook: '<script>', caption: 'Hello & goodbye', duration_ds: 15 }] } };
    const response = await request('/open', { method: 'POST', body: JSON.stringify(grant) });
    assert.equal(response.status, 200);
    const { id } = await response.json();
    const path = `/runtime/${id}`;
    return { id, path, file: `${path}/api/projects/${id}/files/compositions/scene-1.html` };
  };
  return { request, launch, revoke: () => { revoked = true; } };
}

test('hosted saves restore canonical files, reject stale sessions and revoke access', async (t) => {
  const { request, launch, revoke } = fixture(t);
  assert.equal((await request('/api/projects')).status, 404);
  const first = await launch();
  const second = await launch();
  assert.equal((await request(first.file, { headers: { 'x-editor-workspace': 'other' } })).status, 404);
  assert.equal((await request(first.file, { headers: { 'x-editor-board-origin': 'https://other.example' } })).status, 404);
  const projects = await request(`${first.path}/api/projects`);
  assert.deepEqual(await projects.json(), { projects: [{ id: first.id, title: 'Project' }] });
  const tokenResponse = await request(`${first.path}/api/projects/${first.id}/frame-token`);
  const { token: capability } = await tokenResponse.json();
  assert.match(capability, /^[\w-]{43}$/);
  const preview = await request(`${first.path}/api/projects/${first.id}/preview/~${capability}`, { headers: { origin: 'null', 'sec-fetch-dest': 'iframe', 'sec-fetch-site': 'cross-site' } });
  assert.equal(preview.status, 200);
  assert.doesNotMatch(preview.headers.get('content-security-policy'), /frame-ancestors/);
  const html = await preview.text();
  assert.match(html, new RegExp(`/api/video-editor/runtime/${first.id}/api/projects/${first.id}/preview/~`));
  assert.doesNotMatch(html, /<meta name="hyperframes-preview-for-another-site"/);
  assert.equal((await request(`${first.path}/api/projects/${first.id}/preview/~${'a'.repeat(43)}/index.html`, { headers: { 'sec-fetch-site': 'cross-site' } })).status, 404);
  const read = ({ file }) => request(file);
  const initial = await (await read(first)).json();
  assert.match(initial.content, /&lt;script&gt;/);
  assert.match(initial.content, /Hello &amp; goodbye/);
  const save = ({ file }, content, version) => request(file, { method: 'PUT', headers: { 'content-type': 'text/plain', 'if-match': version }, body: content });
  const edited = initial.content.replace('goodbye', 'world');
  assert.equal((await save(first, edited, initial.version)).status, 200);
  const stale = await (await read(second)).json();
  assert.equal((await save(second, stale.content + ' ', stale.version)).status, 409);
  assert.equal((await read(second)).status, 404);
  const third = await launch();
  assert.equal((await (await read(third)).json()).content, edited);
  revoke();
  assert.equal((await read(third)).status, 401);
});
