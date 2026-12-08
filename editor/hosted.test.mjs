import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { createHostedEditor } from './hosted.mjs';

const origin = 'https://video-editor-runtime.internal';
const boardOrigin = 'https://board.example';
const token = 'b'.repeat(64);
const placement = { 'x-editor-workspace': 'ws', 'x-editor-board-origin': boardOrigin };

function fixture(t, render) {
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
  const app = createHostedEditor({ fetchImpl, render });
  t.after(() => app.close());
  const request = (path, init = {}) => app.fetch(new Request(origin + path, { ...init, headers: { ...placement, ...init.headers } }));
  const launch = async (exportEnabled = false) => {
    const grant = { board_origin: boardOrigin, session: token, expires_at: Math.floor(Date.now() / 1000) + 300, workspace: 'ws', project: { id: 'p', title: 'Project', aspect: '9:16', scenes: [{ id: 's', hook: '<script>', caption: 'Hello & goodbye', duration_ds: 15 }] }, ...(exportEnabled ? { export_mp4: true } : {}) };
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

const exportsFor = (session) => `${session.path}/api/projects/${session.id}/export`;
const save = (request, path, content, version) => request(path, {
  method: 'PUT', headers: { 'content-type': 'text/plain', 'if-match': version }, body: content,
});

test('exports only the verified revision, quarantines later saves and protects the result', async (t) => {
  const started = Promise.withResolvers();
  const finish = Promise.withResolvers();
  const { request, launch, revoke } = fixture(t, async (dir, output, signal) => {
    started.resolve();
    await Promise.race([finish.promise, new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }))]);
    signal.throwIfAborted();
    await writeFile(output, await readFile(join(dir, 'compositions/scene-1.html')));
  });
  const first = await launch(true);
  const stale = await launch(true);
  const legacy = await launch();
  const endpoint = exportsFor(first);
  const start = (path = endpoint) => request(path, { method: 'POST' });
  assert.equal((await start(exportsFor(legacy))).status, 404);
  assert.equal((await start()).status, 409);
  const original = await (await request(first.file)).json();
  assert.equal((await save(request, first.file, original.content.replace('goodbye', 'saved caption'), original.version)).status, 200);
  assert.equal((await start(exportsFor(stale))).status, 409);
  const initial = await start();
  assert.equal(initial.status, 202);
  const job = await initial.json();
  await started.promise;
  const receipt = `${endpoint}/${job.id}`;
  assert.equal((await (await start()).json()).id, job.id);
  assert.equal((await request(`${receipt}/download`)).status, 409);
  const saved = await (await request(first.file)).json();
  assert.equal((await save(request, first.file, saved.content.replace('saved caption', 'newer caption'), saved.version)).status, 200);
  assert.equal((await request(`${exportsFor(stale)}/${job.id}/download`)).status, 404);
  finish.resolve();
  const output = await waitExport(request, receipt);
  assert.equal(output.headers.get('content-type'), 'video/mp4');
  assert.match(output.headers.get('content-disposition'), /^attachment;/);
  assert.match(await output.text(), /saved caption/);
  revoke();
  assert.equal((await request(`${receipt}/download`)).status, 401);
});

async function waitExport(request, receipt, timeout = 2_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const state = await (await request(receipt)).json();
    if (state.status === 'complete') return request(`${receipt}/download`);
    if (state.status === 'failed') throw new Error(state.error);
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error('Timed out waiting for the MP4');
}

test('the production image encodes the saved portrait as H.264 MP4', {
  skip: process.env.VIDEO_EDITOR_TEST_RENDER !== 'true', timeout: 190_000,
}, async (t) => {
  const { request, launch } = fixture(t);
  const session = await launch(true);
  const file = `${session.path}/api/projects/${session.id}/files/index.html`;
  const { version } = await (await request(file)).json();
  const caption = 'This saved portrait caption wraps without dropping the final words.';
  const html = `<!doctype html><html><head><style>body{margin:0;background:#182a36;color:#fff}main{width:720px;height:1280px;display:grid;align-items:center}p{margin:0 64px;font:60px/1.25 sans-serif}</style></head><body><main id="composition" data-composition-id="main" data-width="720" data-height="1280" data-start="0" data-duration="1" data-no-timeline><p>${caption}</p></main></body></html>`;
  assert.equal((await save(request, file, html, version)).status, 200);
  const endpoint = exportsFor(session);
  const response = await request(endpoint, { method: 'POST' });
  assert.equal(response.status, 202);
  const { id } = await response.json();
  const download = await waitExport(request, `${endpoint}/${id}`, 180_000);
  assert.equal(download.status, 200);
  const dir = await mkdtemp(join(tmpdir(), 'editor-mp4-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const video = join(dir, 'portrait.mp4');
  await writeFile(video, Buffer.from(await download.arrayBuffer()));
  const run = promisify(execFile);
  const { stdout } = await run('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name,width,height:format=duration', '-of', 'json', video]);
  const meta = JSON.parse(stdout);
  assert.deepEqual(meta.streams[0], { codec_name: 'h264', width: 720, height: 1280 });
  assert.ok(Math.abs(Number(meta.format.duration) - 1) < 0.1);
  const frame = await run('ffmpeg', ['-v', 'error', '-ss', '0.5', '-i', video, '-frames:v', '1', '-pix_fmt', 'gray', '-f', 'rawvideo', '-'], { encoding: 'buffer' });
  const lines = [];
  for (let y = 0; y < 1280; y++) {
    const row = frame.stdout.subarray(y * 720, (y + 1) * 720);
    assert.ok(row.subarray(0, 63).every(pixel => pixel < 180));
    assert.ok(row.subarray(658).every(pixel => pixel < 180));
    if (row.some(pixel => pixel > 180) && (lines.length === 0 || y - lines.at(-1) > 14)) lines.push(y);
    else if (row.some(pixel => pixel > 180)) lines[lines.length - 1] = y;
  }
  assert.ok(lines.length >= 3, `Expected three or more visible lines, got ${lines.length}`);
});
