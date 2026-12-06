import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { openEditor } from './server.mjs';

const port = 34891;
const origin = `http://127.0.0.1:${port}`;
const file = '/api/projects/project/files/index.html';
const original = `<!doctype html><html lang="en"><head><title>Portrait</title></head><body>
<div id="portrait" data-composition-id="main" data-start="0" data-duration="2" data-width="720" data-height="1280" data-no-timeline="">
  <div id="caption" class="clip" data-start="0" data-duration="2" data-track-index="1">Original caption</div>
</div></body></html>`;

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'video-editor-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const projectDir = join(root, 'portrait');
  const otherDir = join(root, 'other');
  const historyRoot = join(root, 'history');
  for (const dir of [projectDir, otherDir]) {
    await mkdir(dir);
    await writeFile(join(dir, 'index.html'), original);
  }
  const open = async () => {
    const { app, close } = await openEditor({ projectDir, port, historyRoot });
    return { request: (path, init) => app.request(origin + path, init), close };
  };
  return { open, otherDir, projectDir };
}

function save(body, version, requestOrigin = origin) {
  return {
    method: 'PUT',
    headers: { 'content-type': 'text/plain', origin: requestOrigin, 'if-match': version },
    body,
  };
}

test('a saved edit survives reopening, and stale saves do not overwrite it', async (t) => {
  const { open } = await fixture(t);
  const first = await open();
  try {
    const { version } = await (await first.request(file)).json();
    const edited = original.replace('Original caption', 'A saved change');
    const response = await first.request(file, save(edited, version));
    assert.equal(response.status, 200);
    const saved = (await response.json()).version;
    assert.notEqual(saved, version);
    assert.equal((await first.request(file, save(original, version))).status, 409);
    await first.close();
    const second = await open();
    try {
      const current = await (await second.request(file)).json();
      assert.equal(current.content, edited);
      assert.equal(current.version, saved);
    } finally {
      await second.close();
    }
  } finally {
    await first.close();
  }
});

test('the instance does not expose a sibling project, non-local requests, or cloud routes', async (t) => {
  const { open, otherDir, projectDir } = await fixture(t);
  const { request, close } = await open();
  t.after(close);
  assert.deepEqual(await (await request('/api/projects')).json(), { projects: [{ id: 'project', title: 'portrait' }] });
  const tree = await (await request('/api/projects/project')).json();
  assert.deepEqual(tree.files, ['index.html']);
  assert.equal(tree.dir, undefined);
  const { version } = await (await request(file)).json();
  assert.equal((await request('/api/projects/other/files/index.html')).status, 404);
  assert.equal((await request('/api/projects/other/files/index.html', save('Not saved', version))).status, 404);
  assert.equal(await readFile(join(otherDir, 'index.html'), 'utf8'), original);
  assert.equal((await request(file, { headers: { host: 'unexpected.example' } })).status, 404);
  assert.equal((await request(file, { headers: { 'sec-fetch-site': 'cross-site' } })).status, 403);
  assert.equal((await request(file, save('Not saved', version, 'null'))).status, 403);
  assert.equal((await request(file, save('Not saved', version, 'https://unexpected.example'))).status, 403);
  assert.equal(await readFile(join(projectDir, 'index.html'), 'utf8'), original);
  assert.equal((await request('/api/assets/global')).status, 404);
  assert.equal((await request('/api/projects/project/render', { method: 'POST', headers: { origin } })).status, 404);
  await symlink(join(otherDir, 'index.html'), join(projectDir, 'linked.html'));
  assert.equal((await request('/api/projects/project/files/linked.html')).status, 403);
});

test('the compiled preview is runnable but cannot get the editor origin', async (t) => {
  const { open } = await fixture(t);
  const { request, close } = await open();
  t.after(close);
  const project = '/api/projects/project';
  const { token } = await (await request(`${project}/frame-token`)).json();
  const { ticket } = await (await request(`${project}/preview-ticket`)).json();
  const preview = await request(`${project}/preview/~${token}?hf-doc=${ticket}`, {
    headers: { 'sec-fetch-site': 'same-origin', 'sec-fetch-dest': 'iframe' },
  });
  assert.equal(preview.status, 200);
  const policy = preview.headers.get('content-security-policy');
  assert.match(policy, /sandbox allow-scripts;/);
  assert.doesNotMatch(policy, /allow-same-origin/);
  assert.match(await preview.text(), /Original caption/);
  assert.match(await (await request(`${project}/lint`)).text(), /^\{"findings":\[/);
  const runtime = await request('/runtime.js', { headers: { 'sec-fetch-site': 'cross-site' } });
  assert.equal(runtime.status, 200);
  await runtime.body.cancel();
});
