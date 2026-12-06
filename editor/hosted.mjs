import { serve } from '@hono/node-server';
import { createHash, randomBytes } from 'node:crypto';
import { lstat, mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { editorAsset, openEditor } from './server.mjs';

const maxFile = 16 * 1024 * 1024;
const maxTotal = 24 * 1024 * 1024;
const maxFiles = 128;
const opaqueId = /^[a-f0-9]{64}$/;
const scopes = /^\/(?:session|api\/projects)\/([a-f0-9]{48})(?:\/|$)/;
const scopedShell = /^\/session\/[a-f0-9]{48}\/(editor-config\.js)?$/;
const previewCapability = /^\/api\/projects\/[a-f0-9]{48}\/preview\/~[\w-]{43}(?:\/|$)/;
const scopedGlobals = new Set(['/api/projects', '/api/environment/ffmpeg']);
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

const launchHtml = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Video Studio</title></head><body><p id="status">Opening Video Studio…</p><script>const code=location.hash.slice(1);history.replaceState(null,'',location.pathname);if(!code){document.getElementById('status').textContent='This launch link is invalid.'}else{fetch('/launch',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({code})}).then(r=>{if(!r.ok)throw Error();return r.json()}).then(({path})=>location.replace(path)).catch(()=>{document.getElementById('status').textContent='Unable to open Video Studio. Please launch it again.'})}</script></body></html>`;

export function createHostedEditor({ editorOrigin, boardOrigin, serviceSecret, boardRelay = false, fetchImpl = fetch }) {
  editorOrigin = configuredOrigin(editorOrigin, 'EDITOR_ORIGIN');
  boardOrigin = configuredOrigin(boardOrigin, 'BOARD_ORIGIN');
  if (editorOrigin === boardOrigin || !opaqueId.test(serviceSecret)) throw new Error('Separate editor origin and a 64-character hex service secret are required');
  if (typeof boardRelay !== 'boolean' || (boardRelay && (editorOrigin !== 'https://video-editor-demo.agenticos.hk' || boardOrigin !== 'https://demo-company.cadencecloud.app'))) throw new Error('Invalid board relay configuration');
  const host = new URL(editorOrigin).host;
  const secure = editorOrigin.startsWith('https:');
  const cookieName = (id) => `${secure ? '__Host-video-studio' : 'video-studio-loopback'}-${id}`;
  const sessions = new Map();
  const board = (path, token, init = {}) => fetchImpl((boardRelay ? 'http://video-editor-board.internal' : boardOrigin) + path, { ...init, redirect: 'error', headers: { ...init.headers, authorization: `Bearer ${token}` } });
  async function dispose(id) {
    const session = sessions.get(id);
    if (!session) return;
    sessions.delete(id);
    await session.editor.close();
    await rm(session.root, { recursive: true, force: true });
  }
  const timer = setInterval(() => {
    for (const [id, session] of sessions) if (session.expires <= Date.now()) void session.queue.then(() => dispose(id));
  }, 60000);
  timer.unref();
  async function launch(request) {
    if (request.headers.get('origin') !== editorOrigin || request.headers.get('content-type')?.split(';')[0] !== 'application/json') return new Response('Forbidden', { status: 403 });
    const body = await boundedBytes(request, 128).then((bytes) => JSON.parse(bytes.toString('utf8'))).catch(() => null);
    if (!body || Object.keys(body).length !== 1 || typeof body.code !== 'string' || !opaqueId.test(body.code)) return new Response('Invalid launch', { status: 400 });
    const redeemed = await board('/api/video-editor/session', serviceSecret, { method: 'POST', headers: { 'content-type': 'application/json', origin: request.headers.get('origin') }, body: JSON.stringify({ code: body.code }) });
    if (!redeemed.ok) return new Response('Launch denied', { status: 401 });
    const grant = await redeemed.json();
    if (typeof grant.session !== 'string' || !opaqueId.test(grant.session) || !Number.isSafeInteger(grant.expires_at) || grant.expires_at * 1000 <= Date.now() || typeof grant.workspace !== 'string' || typeof grant.project?.id !== 'string') return new Response('Invalid grant', { status: 502 });
    const root = await mkdtemp(join(tmpdir(), 'video-studio-'));
    try {
      const dir = join(root, 'project');
      await mkdir(dir);
      let revision = '0';
      const storedBlobs = new Set();
      let savedFiles = null;
      const response = await board('/api/video-editor/revision', grant.session);
      if (response.status === 404) await seed(dir, grant.project);
      else {
        if (!response.ok) throw new Error('Cannot read revision');
        const manifest = await response.json();
        if (typeof manifest.revision !== 'string' || !manifest.revision || /["\r\n]/.test(manifest.revision)) throw new Error('Invalid revision');
        validateFiles(manifest.files);
        revision = manifest.revision;
        savedFiles = JSON.stringify(manifest.files);
        for (const file of manifest.files) {
          const blob = await board(`/api/video-editor/blobs/${file.sha256}`, grant.session);
          if (!blob.ok || (blob.headers.has('content-length') && Number(blob.headers.get('content-length')) !== file.size)) throw new Error('Cannot read blob');
          const bytes = await boundedBytes(blob, file.size);
          if (bytes.length !== file.size || digest(bytes) !== file.sha256) throw new Error('Corrupt blob');
          const path = join(dir, file.path);
          await mkdir(dirname(path), { recursive: true });
          await writeFile(path, bytes, { flag: 'wx' });
          storedBlobs.add(file.sha256);
        }
      }
      const id = randomBytes(24).toString('hex');
      const cookie = randomBytes(32).toString('hex');
      const editor = await openEditor({ projectDir: dir, historyRoot: join(root, 'history'), editorOrigin, projectTitle: grant.project.title, projectId: id });
      sessions.set(id, { root, dir, editor, cookie, token: grant.session, expires: grant.expires_at * 1000, revision, savedFiles, storedBlobs, queue: Promise.resolve() });
      return Response.json({ path: `/session/${id}/` }, { headers: { 'set-cookie': `${cookieName(id)}=${cookie}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${Math.floor((grant.expires_at * 1000 - Date.now()) / 1000)}${secure ? '; Secure' : ''}`, 'cache-control': 'no-store' } });
    } catch (error) {
      await rm(root, { recursive: true, force: true });
      throw error;
    }
  }
  async function handle(request) {
    const url = new URL(request.url);
    if (request.headers.get('host') !== host) return new Response('Not found', { status: 404 });
    if (url.pathname === '/launch' && request.method === 'GET') return new Response(launchHtml, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'content-security-policy': "default-src 'none'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'" } });
    if (url.pathname === '/launch' && request.method === 'POST') return launch(request);
    const read = request.method === 'GET' || request.method === 'HEAD';
    if (read) {
      const asset = await editorAsset(url.pathname);
      if (asset) {
        asset.headers.set('X-Content-Type-Options', 'nosniff');
        return asset;
      }
    }
    const id = scopes.exec(url.pathname)?.[1] ?? (scopedGlobals.has(url.pathname) ? request.headers.get('x-video-editor-scope') : null);
    const session = sessions.get(id);
    const cookie = cookieName(id);
    const matches = (request.headers.get('cookie') ?? '').split(';').map((part) => part.trim()).filter((part) => part.startsWith(`${cookie}=`));
    const hasCookie = session && matches.length === 1 && matches[0] === `${cookie}=${session.cookie}`;
    // The engine independently verifies this per-session preview capability. Opaque
    // iframe resources cannot send the host cookie. Never admit tokenless reads here.
    const hasPreviewPath = (read || request.method === 'OPTIONS') && previewCapability.test(url.pathname);
    if (!session || (!hasCookie && !hasPreviewPath)) return new Response('Unauthorized', { status: 401 });
    const localShell = scopedShell.exec(url.pathname);
    if (url.pathname.startsWith('/session/') && (!read || !localShell)) return new Response('Not found', { status: 404 });
    if (!read && !hasPreviewPath && request.headers.get('origin') !== editorOrigin) return new Response('Forbidden', { status: 403 });
    const run = async () => {
      if (!sessions.has(id) || session.expires <= Date.now()) { await dispose(id); return new Response('Unauthorized', { status: 401 }); }
      const check = await board('/api/video-editor/session', session.token);
      if (check.status !== 204) { await dispose(id); return new Response('Unauthorized', { status: 401 }); }
      const forward = new URL(request.url);
      forward.protocol = new URL(editorOrigin).protocol;
      forward.host = host;
      if (localShell) forward.pathname = '/' + (localShell[1] ?? '');
      let response;
      try {
        response = await session.editor.app.fetch(new Request(forward, { method: request.method, headers: request.headers, body: request.body, duplex: 'half' }));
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
          const result = await board(`/api/video-editor/blobs/${file.sha256}`, session.token, { method: 'PUT', headers: { 'content-length': String(file.size) }, body: contents.get(file.path) });
          if (result.status !== 204) throw new Error('Cannot save blob');
          session.storedBlobs.add(file.sha256);
        }
        const result = await board('/api/video-editor/revision', session.token, { method: 'PUT', headers: { 'content-type': 'application/json', 'if-match': `"${session.revision}"` }, body: JSON.stringify({ files }) });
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
    if (process.env.BOARD_RELAY !== undefined && !['true', 'false'].includes(process.env.BOARD_RELAY)) throw new Error('Invalid BOARD_RELAY');
    const app = createHostedEditor({ editorOrigin: process.env.EDITOR_ORIGIN, boardOrigin: process.env.BOARD_ORIGIN, serviceSecret: process.env.EDITOR_SERVICE_SECRET, boardRelay: process.env.BOARD_RELAY === 'true' });
    const hostname = process.env.HOSTED_BIND || '127.0.0.1';
    if (!['127.0.0.1', '0.0.0.0'].includes(hostname)) throw new Error('Invalid HOSTED_BIND');
    const server = serve({ fetch: app.fetch, hostname, port }, () => console.log(`Video Studio listening on ${hostname}:${port}`));
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => { server.close(); void app.close(); });
  } catch (error) { console.error(`Cannot start Video Studio: ${error.message}`); process.exitCode = 1; }
}
