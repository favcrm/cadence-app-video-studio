import { serve } from '@hono/node-server';
import { createHash, randomBytes } from 'node:crypto';
import { lstat, mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { editorAsset, openEditor } from './server.mjs';
import { createExportJobs, renderMp4 } from './export-jobs.mjs';

const maxFile = 16 * 1024 * 1024;
const maxTotal = 24 * 1024 * 1024;
const maxFiles = 128;
const opaqueId = /^[a-f0-9]{64}$/;
const runtimePath = /^\/runtime\/([a-f0-9]{48})(\/.*)$/;
const previewCapability = /^\/api\/projects\/[a-f0-9]{48}\/preview\/~[\w-]{43}(?:\/|$)/;
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function configuredOrigin(value, name) {
  const url = new URL(value);
  const loopback = url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if ((!loopback && url.protocol !== 'https:') || url.origin !== value || url.username || url.password) throw new Error(`${name} must be an HTTPS origin (HTTP is allowed only on loopback)`);
  return url.origin;
}

function validPath(path) {
  return typeof path === 'string' && Buffer.byteLength(path) <= 512 && !/[\\%:?#\x00-\x1f\x7f]/.test(path) &&
    path.split('/').every((part) => part && part !== '.' && part !== '..') && !/\.(?:zip|tar|tgz|gz|bz2|xz|7z|rar|zst|cab|iso|jar|war|ear)$/i.test(path);
}

function validateFiles(files) {
  if (!Array.isArray(files) || files.length > maxFiles) throw new Error('Invalid manifest');
  let total = 0;
  const names = new Set();
  for (const file of files) {
    if (!file || !validPath(file.path) || names.has(file.path) || !/^[a-f0-9]{64}$/.test(file.sha256) || !Number.isSafeInteger(file.size) || file.size < 0 || file.size > maxFile) throw new Error('Invalid manifest');
    names.add(file.path);
    total += file.size;
  }
  if (total > maxTotal || !names.has('index.html')) throw new Error('Invalid manifest');
}

async function seed(dir, project) {
  const dimensions = { '9:16': [720, 1280], '16:9': [1280, 720], '1:1': [1080, 1080] }[project.aspect];
  if (!dimensions || !Array.isArray(project.scenes) || project.scenes.length >= maxFiles || typeof project.title !== 'string') throw new Error('Invalid project');
  const [width, height] = dimensions;
  const bounds = `data-width="${width}" data-height="${height}"`;
  const mounts = [];
  let start = 0;
  for (const [index, scene] of project.scenes.entries()) {
    if (typeof scene.hook !== 'string' || typeof scene.caption !== 'string' || !Number.isSafeInteger(scene.duration_ds) || scene.duration_ds <= 0 || scene.duration_ds > 36000) throw new Error('Invalid scene');
    const id = `scene-${index + 1}`;
    const duration = scene.duration_ds / 10;
    const path = `compositions/${id}.html`;
    if (!index) await mkdir(join(dir, 'compositions'));
    const child = `<template id="${id}-template"><section id="${id}" data-composition-id="${id}" data-start="0" data-duration="${duration}" ${bounds} data-no-timeline><div class="scene-copy"><h1>${escapeHtml(scene.hook)}</h1><p>${escapeHtml(scene.caption)}</p></div></section></template>`;
    await writeFile(join(dir, path), child);
    mounts.push(`<div id="clip-${id}" data-composition-id="${id}" data-composition-src="${path}" data-start="${start / 10}" data-duration="${duration}" data-track-index="1" ${bounds}></div>`);
    start += scene.duration_ds;
  }
  const css = `html,body{margin:0;background:#101113;color:#f5f6fa;font-family:system-ui,sans-serif}#composition{position:relative;overflow:hidden;width:${width}px;height:${height}px;background:#101113}[data-composition-src],.scene-copy{position:absolute;inset:0}.scene-copy{box-sizing:border-box;display:flex;flex-direction:column;justify-content:center;gap:24px;padding:${Math.round(width * 0.08)}px;overflow-wrap:anywhere}.scene-copy h1,.scene-copy p{margin:0}.scene-copy h1{font-size:${Math.round(Math.min(height, width) * 0.085)}px;line-height:1.05}.scene-copy p{font-size:${Math.round(Math.min(height, width) * 0.045)}px;line-height:1.35;color:#bbc2cd}`;
  await writeFile(join(dir, 'index.html'), `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(project.title)}</title><style>${css}</style></head><body><div id="composition" data-composition-id="main" data-start="0" data-duration="${Math.max(start / 10, 0.1)}" ${bounds} data-no-timeline>${mounts.join('\n')}</div></body></html>`);
}

async function snapshot(dir) {
  const files = [];
  const contents = new Map();
  let total = 0;
  async function walk(relative = '') {
    for (const entry of await readdir(join(dir, relative), { withFileTypes: true })) {
      const path = relative ? `${relative}/${entry.name}` : entry.name;
      const sidecar = path === '.hyperframes' || path === '.hyperframes/studio-manual-edits.json' || path === '.hyperframes/studio-motion.json';
      if (!sidecar && (path.startsWith('.') || /^(?:node_modules|renders)(?:\/|$)/.test(path))) continue;
      if (!validPath(path) || entry.isSymbolicLink()) throw new Error('Unsafe project file');
      if (entry.isDirectory()) await walk(path);
      else if (entry.isFile()) {
        const size = (await lstat(join(dir, path))).size;
        if (size > maxFile || total + size > maxTotal || files.length === maxFiles) throw new Error('Project storage limit reached');
        const bytes = await readFile(join(dir, path));
        if (bytes.length !== size) throw new Error('Project file changed during save');
        total += size;
        files.push({ path, sha256: digest(bytes), size: bytes.length });
        contents.set(path, bytes);
      } else throw new Error('Unsafe project file');
    }
  }
  await walk();
  files.sort((a, b) => a.path.localeCompare(b.path));
  validateFiles(files);
  return { files, contents };
}

async function boundedBytes(response, max) {
  const reader = response.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > max) {
        await reader.cancel();
        throw new Error('Body exceeds limit');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, size);
}

export function createHostedEditor({ fetchImpl = fetch, render = renderMp4, exportCapacity = true } = {}) {
  const sessions = new Map();
  const board = (origin, path, token, init = {}) => fetchImpl((process.env.BOARD_RELAY === 'true' ? 'http://video-editor-board.internal' : origin) + path, { ...init, redirect: 'error', headers: { ...init.headers, ...(process.env.BOARD_RELAY === 'true' ? { 'x-editor-board-origin': origin } : {}), authorization: `Bearer ${token}` } });
  const exports = createExportJobs(render);
  async function materialize(origin, token, files, dir, storedBlobs) {
    validateFiles(files);
    for (const file of files) {
      const blob = await board(origin, `/api/video-editor/blobs/${file.sha256}`, token);
      if (!blob.ok || (blob.headers.has('content-length') && Number(blob.headers.get('content-length')) !== file.size)) throw new Error('Cannot read blob');
      const bytes = await boundedBytes(blob, file.size);
      if (bytes.length !== file.size || digest(bytes) !== file.sha256) throw new Error('Corrupt blob');
      const path = join(dir, file.path);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, bytes, { flag: 'wx' });
      storedBlobs?.add(file.sha256);
    }
  }
  async function dispose(id) {
    const session = sessions.get(id);
    if (!session) return;
    sessions.delete(id);
    await exports.remove(session);
    await session.editor.close();
    await rm(session.root, { recursive: true, force: true });
  }
  const timer = setInterval(() => {
    for (const [id, session] of sessions) if (session.expires <= Date.now()) void session.queue.then(() => dispose(id));
  }, 60000);
  timer.unref();
  async function launch(request) {
    const grant = await boundedBytes(request, 1024 * 1024).then((bytes) => JSON.parse(bytes.toString('utf8'))).catch(() => null);
    if (!grant || typeof grant.session !== 'string' || !opaqueId.test(grant.session) || !Number.isSafeInteger(grant.expires_at) || grant.expires_at * 1000 <= Date.now() || typeof grant.workspace !== 'string' || !grant.workspace || typeof grant.project?.id !== 'string') return new Response('Invalid grant', { status: 400 });
    let boardOrigin;
    try { boardOrigin = configuredOrigin(grant.board_origin, 'board_origin'); } catch { return new Response('Invalid origin', { status: 400 }); }
    const root = await mkdtemp(join(tmpdir(), 'video-studio-'));
    try {
      const dir = join(root, 'project');
      await mkdir(dir);
      let revision = '0';
      const storedBlobs = new Set();
      let savedFiles = null;
      const response = await board(boardOrigin, '/api/video-editor/revision', grant.session);
      if (response.status === 404) await seed(dir, grant.project);
      else {
        if (!response.ok) throw new Error('Cannot read revision');
        const manifest = await response.json();
        if (typeof manifest.revision !== 'string' || !manifest.revision || /["\r\n]/.test(manifest.revision)) throw new Error('Invalid revision');
        revision = manifest.revision;
        savedFiles = JSON.stringify(manifest.files);
        await materialize(boardOrigin, grant.session, manifest.files, dir, storedBlobs);
      }
      const id = randomBytes(24).toString('hex');
      const prefix = `/api/video-editor/runtime/${id}`;
      const exportEnabled = exportCapacity && grant.export_mp4 === true;
      const editor = await openEditor({ projectDir: dir, historyRoot: join(root, 'history'), editorOrigin: boardOrigin, projectTitle: grant.project.title, projectId: id, runtimePrefix: prefix, exportEnabled });
      sessions.set(id, { root, dir, editor, boardOrigin, workspace: grant.workspace, token: grant.session, expires: grant.expires_at * 1000, revision, savedFiles, storedBlobs, exportEnabled, queue: Promise.resolve() });
      return Response.json({ id }, { headers: { 'cache-control': 'no-store' } });
    } catch (error) {
      await rm(root, { recursive: true, force: true });
      throw error;
    }
  }
  async function handle(request) {
    const url = new URL(request.url);
    if (url.pathname === '/health' && request.method === 'GET') return new Response(null, { status: 204 });
    if (url.pathname === '/open' && request.method === 'POST') return launch(request);
    const match = runtimePath.exec(url.pathname);
    if (!match) return new Response('Not found', { status: 404 });
    const [, id, leaf] = match;
    const session = sessions.get(id);
    if (!session || request.headers.get('x-editor-workspace') !== session.workspace || request.headers.get('x-editor-board-origin') !== session.boardOrigin) return new Response('Not found', { status: 404 });
    const read = request.method === 'GET' || request.method === 'HEAD';
    const preview = previewCapability.test(leaf) && (read || request.method === 'OPTIONS');
    const asset = read && await editorAsset(leaf);
    if (asset) {
      asset.headers.set('Access-Control-Allow-Origin', '*');
      asset.headers.set('X-Content-Type-Options', 'nosniff');
      return asset;
    }
    if (leaf === '/frame' && !read) return new Response('Not found', { status: 404 });
    if (leaf !== '/frame' && !leaf.startsWith('/api/')) return new Response('Not found', { status: 404 });
    const run = async () => {
      if (!sessions.has(id) || session.expires <= Date.now()) { await dispose(id); return new Response('Unauthorized', { status: 401 }); }
      const check = await board(session.boardOrigin, '/api/video-editor/session', session.token);
      if (check.status !== 204) { await dispose(id); return new Response('Unauthorized', { status: 401 }); }
      const exportPath = `/api/projects/${id}/export`;
      if (session.exportEnabled && leaf === exportPath && request.method === 'POST') {
        const saved = await board(session.boardOrigin, '/api/video-editor/revision', session.token);
        if (saved.status === 404) return Response.json({ error: 'Save an edit before exporting.' }, { status: 409 });
        if (!saved.ok) return Response.json({ error: 'The saved revision is unavailable.' }, { status: 502 });
        const { revision, files } = await saved.json();
        if (revision !== session.revision) return Response.json({ error: 'The project changed. Reopen it before exporting.' }, { status: 409 });
        return exports.start(session, revision, (dir) => materialize(session.boardOrigin, session.token, files, dir));
      }
      if (session.exportEnabled && request.method === 'GET' && leaf.startsWith(`${exportPath}/`)) {
        const match = /^([a-f0-9]{48})(\/download)?$/.exec(leaf.slice(exportPath.length + 1));
        if (match) return exports.read(session, match[1], Boolean(match[2]));
      }
      const forward = new URL(session.boardOrigin + (leaf === '/frame' ? '/' : leaf) + url.search);
      let response;
      try {
        const headers = new Headers(request.headers);
        headers.set('host', new URL(session.boardOrigin).host);
        if (!read && !preview) headers.set('origin', session.boardOrigin);
        headers.delete('cookie');
        // A scoped preview capability is verified by the engine before data is
        // returned. Opaque frames otherwise appear cross-site to its timeline.
        if (preview || (leaf.startsWith('/api/') && !headers.has('sec-fetch-site'))) {
          headers.set('sec-fetch-site', 'same-origin');
        }
        response = await session.editor.app.fetch(new Request(forward, { method: request.method, headers, body: request.body, duplex: 'half' }));
      } catch (error) {
        await dispose(id);
        throw error;
      }
      if (read || request.method === 'OPTIONS') return response;
      if (!response.ok) return response;
      try {
        const { files, contents } = await snapshot(session.dir);
        const fingerprint = JSON.stringify(files);
        if (session.savedFiles === fingerprint) return response;
        for (const file of files) {
          if (session.storedBlobs.has(file.sha256)) continue;
          const result = await board(session.boardOrigin, `/api/video-editor/blobs/${file.sha256}`, session.token, { method: 'PUT', headers: { 'content-length': String(file.size) }, body: contents.get(file.path) });
          if (result.status !== 204) throw new Error('Cannot save blob');
          session.storedBlobs.add(file.sha256);
        }
        const result = await board(session.boardOrigin, '/api/video-editor/revision', session.token, { method: 'PUT', headers: { 'content-type': 'application/json', 'if-match': `"${session.revision}"` }, body: JSON.stringify({ files }) });
        if (result.status === 409) { await dispose(id); return new Response('Revision conflict; launch again', { status: 409 }); }
        if (!result.ok) throw new Error('Cannot save revision');
        const manifest = await result.json();
        if (typeof manifest.revision !== 'string' || !manifest.revision || /["\r\n]/.test(manifest.revision)) throw new Error('Invalid revision');
        session.revision = manifest.revision;
        session.savedFiles = fingerprint;
        return response;
      } catch {
        await dispose(id);
        return new Response('Save failed; launch again', { status: 502 });
      }
    };
    const result = session.queue.then(run, run);
    session.queue = result.then(() => {}, () => {});
    return result;
  }
  return { fetch: async (request) => {
    let response;
    try { response = await handle(request); }
    catch { response = new Response('Service unavailable', { status: 502 }); }
    response.headers.set('Cache-Control', 'no-store');
    response.headers.set('Referrer-Policy', 'no-referrer');
    return response;
  }, close: async () => { clearInterval(timer); await Promise.all([...sessions].map(async ([id, session]) => { await session.queue; await dispose(id); })); } };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const port = Number(process.env.PORT || 34891);
    if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Invalid PORT');
    await readFile(fileURLToPath(new URL('./dist/index.html', import.meta.url)));
    const app = createHostedEditor({ exportCapacity: process.env.EDITOR_EXPORT_CAPACITY !== 'false' });
    const hostname = process.env.HOSTED_BIND || '127.0.0.1';
    if (!['127.0.0.1', '0.0.0.0'].includes(hostname)) throw new Error('Invalid HOSTED_BIND');
    const server = serve({ fetch: app.fetch, hostname, port }, () => console.log(`Video Studio listening on ${hostname}:${port}`));
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => { server.close(); void app.close(); });
  } catch (error) { console.error(`Cannot start Video Studio: ${error.message}`); process.exitCode = 1; }
}
