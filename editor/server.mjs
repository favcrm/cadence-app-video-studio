import { serve } from '@hono/node-server';
import { bundleToSingleHtml } from '@hyperframes/core/compiler';
import { lintHyperframeHtml, lintProject } from '@hyperframes/lint';
import { createStudioApi, DEFAULT_HISTORY_ROOT, historyCache, openProjectHistory } from '@hyperframes/studio-server';
import { Hono } from 'hono';
import { createReadStream } from 'node:fs';
import { lstat, realpath, readFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath, pathToFileURL } from 'node:url';

const host = '127.0.0.1';
const bundled = new URL('./dist/', import.meta.url);
const runtime = fileURLToPath(import.meta.resolve('@hyperframes/core/runtime'));
const license = join(dirname(fileURLToPath(import.meta.resolve('@hyperframes/studio'))), '..', 'LICENSE');
const gsap = dirname(fileURLToPath(import.meta.resolve('gsap/dist/gsap.min.js')));
const mime = { js: 'text/javascript', css: 'text/css', woff2: 'font/woff2', svg: 'image/svg+xml', wasm: 'application/wasm' };

async function sendFile(path, contentType) {
  const file = await lstat(path).catch((error) => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (!file?.isFile()) return new Response('Not found', { status: 404 });
  return new Response(Readable.toWeb(createReadStream(path)), {
    headers: { 'Content-Type': contentType, 'Content-Length': String(file.size) },
  });
}

export async function editorAsset(path) {
  if (path === '/third-party-license') return sendFile(license, 'text/plain; charset=utf-8');
  if (path === '/runtime.js') return sendFile(runtime, mime.js);
  const asset = /^\/assets\/((?:[\w-]+\.)+(js|css|woff2|svg|wasm))$/.exec(path);
  if (asset) return sendFile(fileURLToPath(new URL(`assets/${asset[1]}`, bundled)), mime[asset[2]]);
  const animation = /^\/animation\/gsap@3\.15\.0\/dist\/([\w-]+\.min\.js)$/.exec(path);
  return animation ? sendFile(join(gsap, animation[1]), mime.js) : null;
}

export async function openEditor({ projectDir, port, historyRoot = DEFAULT_HISTORY_ROOT, editorOrigin, projectTitle, projectId = 'project', runtimePrefix = '', exportEnabled = false }) {
  const dir = await realpath(projectDir);
  if (!(await lstat(join(dir, 'index.html'))).isFile()) throw new Error('Project must contain a regular index.html file.');
  const title = projectTitle ?? basename(dir);
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(projectId)) throw new Error('Invalid project ID.');
  const project = { id: projectId, dir, title };
  const projectBase = `/api/projects/${project.id}`;
  const origin = editorOrigin ?? `http://${host}:${port}`;
  const editor = new Hono();
  const previewRoute = /^\/preview(?:\/|$)/;
  const publicPreviewScripts = /^\/(?:runtime\.js|animation\/gsap@3\.15\.0\/dist\/[\w-]+\.min\.js)$/;
  const projectOperations = /^\/(?:signature|files|file-mutations|gsap-animations|gsap-mutations(?:-batch|-rollback)?|gsap-mutation-capabilities|preview(?:-ticket)?|frame-token|lint|upload|duplicate-file|history|recovery-drafts|media\/metadata|image-thumbnail|waveform|peaks|pcm)(?:\/|$)/;
  const shellPolicy = [
    "default-src 'none'", `script-src ${runtimePrefix ? origin : "'self'"} 'unsafe-inline' 'wasm-unsafe-eval'`, `style-src ${runtimePrefix ? origin : "'self'"} 'unsafe-inline'`,
    `img-src ${runtimePrefix ? origin : "'self'"} data: blob:`, `font-src ${runtimePrefix ? origin : "'self'"} data:`, `media-src ${runtimePrefix ? origin : "'self'"} blob: data:`,
    `frame-src ${runtimePrefix ? origin : "'self'"} blob:`, "worker-src 'self' blob:", `connect-src ${runtimePrefix ? `${origin}${runtimePrefix}/` : "'self'"}`, `frame-ancestors ${runtimePrefix ? origin : "'none'"}`,
    "base-uri 'none'", "form-action 'none'",
  ].join('; ');
  const previewPolicy = [
    'sandbox allow-scripts', "default-src 'none'", `script-src ${origin} 'unsafe-inline' blob:`,
    "style-src 'unsafe-inline'", `img-src ${origin} data: blob:`, `font-src ${origin} data:`,
    `media-src ${origin} blob: data:`, `connect-src ${origin}`, `base-uri ${origin}`,
    "form-action 'none'",
  ].join('; ');

  editor.use(async (c, next) => {
    const request = c.req;
    if (new URL(request.url).origin !== origin || (request.header('host') ?? new URL(request.url).host) !== new URL(origin).host) {
      return c.text('Not found', 404);
    }
    const read = request.method === 'GET' || request.method === 'HEAD';
    const preview = read && request.path.startsWith(`${projectBase}/`) && previewRoute.test(request.path.slice(projectBase.length));
    const site = request.header('sec-fetch-site');
    const preflight = request.method === 'OPTIONS' && previewRoute.test(request.path.slice(projectBase.length)) &&
      request.path.startsWith(`${projectBase}/preview/~`);
    if ((!read && !preflight && request.header('origin') !== origin) ||
        (!preview && !preflight && !publicPreviewScripts.test(request.path) && site && site !== 'same-origin' && site !== 'none')) {
      return c.text('Forbidden', 403);
    }
    await next();
    c.header('Referrer-Policy', 'no-referrer');
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Cache-Control', 'no-store');
    // Append instead of disabling any isolation supplied by the engine.
    c.header('Content-Security-Policy', preview ? previewPolicy : shellPolicy, { append: true });
  });

  editor.get('/', async () => {
    if (!runtimePrefix) return sendFile(fileURLToPath(new URL('index.html', bundled)), 'text/html; charset=utf-8');
    const html = await readFile(fileURLToPath(new URL('index.html', bundled)), 'utf8');
    const config = `<script>
globalThis.__VIDEO_STUDIO_PREFIX__=${JSON.stringify(runtimePrefix)};
globalThis.__VIDEO_STUDIO_EXPORT_ENABLED__=${JSON.stringify(exportEnabled)};
globalThis.__HF_STUDIO_ENV__={VITE_STUDIO_OPAQUE_PREVIEW_ENABLED:true,VITE_STUDIO_API_SAME_ORIGIN_CREDENTIALS:false};
globalThis.__HF_CLI_TELEMETRY_DISABLED=true;
(() => {
  let resolvePort;
  const ready = new Promise(resolve => { resolvePort = resolve; });
  const pending = new Map();
  let next = 0;
  addEventListener('message', function init(event) {
    if (event.source !== parent || event.origin !== location.origin || event.data?.type !== 'video-editor-port.v1' || event.ports.length !== 1) return;
    removeEventListener('message', init);
    const port = event.ports[0];
    port.onmessage = ({data}) => {
      const entry = pending.get(data?.id);
      if (!entry) return;
      pending.delete(data.id);
      entry.resolve(new Response(data.body, {status:data.status, headers:data.headers}));
    };
    port.start();
    resolvePort(port);
  });
  Object.defineProperty(globalThis, '__VIDEO_STUDIO_DOWNLOAD__', {value: async (path) => {
    const port = await ready;
    port.postMessage({type:'download', path});
  }});
  Object.defineProperty(globalThis, '__VIDEO_STUDIO_FETCH__', {value: async (input, init) => {
    const request = new Request(input instanceof Request ? input : new URL(input, location.href), init);
    const url = new URL(request.url);
    let path = url.pathname;
    if (path.startsWith(globalThis.__VIDEO_STUDIO_PREFIX__ + '/api/')) path = path.slice(globalThis.__VIDEO_STUDIO_PREFIX__.length);
    if (url.origin !== location.origin || !path.startsWith('/api/')) throw new TypeError('Invalid editor API URL');
    const port = await ready;
    const body = request.body ? await request.arrayBuffer() : null;
    const id = String(++next);
    // The upstream marker deduplicates its file-watcher events, which the hosted
    // editor does not subscribe to. It is not a credential for this bridge.
    request.headers.delete('x-hyperframes-write-token');
    return new Promise((resolve, reject) => {
      if (request.signal.aborted) return reject(request.signal.reason);
      pending.set(id, {resolve, reject});
      request.signal.addEventListener('abort', () => { if (pending.delete(id)) reject(request.signal.reason); }, {once:true});
      port.postMessage({id, path:path + url.search, method:request.method, headers:[...request.headers], body}, body ? [body] : []);
    });
  }});
})();
</script>`;
    return new Response(html.replace(/<script[^>]*src="\.\/editor-config\.js"[^>]*><\/script>/, config), { headers: { 'content-type': 'text/html; charset=utf-8' } });
  });
  editor.get('/editor-config.js', (c) => {
    c.header('Content-Type', 'text/javascript; charset=utf-8');
    return c.body(
      `globalThis.__VIDEO_STUDIO_PROJECT_TITLE__=${JSON.stringify(title)};\n` +
      `globalThis.__VIDEO_STUDIO_SCOPE__=${JSON.stringify(editorOrigin ? projectId : null)};\n` +
      `globalThis.__HF_STUDIO_ENV__=${JSON.stringify({
        VITE_STUDIO_OPAQUE_PREVIEW_ENABLED: true,
        VITE_STUDIO_API_SAME_ORIGIN_CREDENTIALS: !!editorOrigin,
      })};\n` +
      'globalThis.__HF_CLI_TELEMETRY_DISABLED=true;',
    );
  });
  editor.get('/third-party-license', async (c) => await editorAsset(c.req.path) ?? c.notFound());
  editor.get('/assets/:name', async (c) => await editorAsset(c.req.path) ?? c.notFound());
  editor.get('/runtime.js', async (c) => await editorAsset(c.req.path) ?? c.notFound());
  editor.get('/animation/:package/dist/:name', async (c) => await editorAsset(c.req.path) ?? c.notFound());

  editor.get('/api/projects', (c) => c.json({ projects: [{ id: project.id, title }] }));
  editor.get('/api/environment/ffmpeg', (c) => c.json({ ok: false, title: 'Export is not available in this editor' }));
  const history = historyCache((projectDir) => openProjectHistory({ projectDir, historyRoot }));
  const engine = createStudioApi({
    listProjects: () => [project],
    resolveProject: (id) => id === project.id ? project : null,
    history: ({ dir }) => history.get(dir),
    bundle: bundleToSingleHtml,
    lint: lintHyperframeHtml,
    lintProject: (dir) => lintProject(dir, join(dir, 'index.html'), { host: 'studio' }),
    runtimeUrl: `${runtimePrefix}/runtime.js`,
    gsapLocalRoot: `${runtimePrefix}/animation`,
    outsideAssetsAllowed: () => false,
    serverOrigin: () => origin,
    rendersDir: () => join(dir, 'renders'),
    startRender() { throw new Error('Export is not available in this editor.'); },
  }, { sandboxDirectOpens: true, refuseOtherSitesPlainFileLoads: true, allowedHosts: [new URL(origin).hostname] });

  editor.all('/api/*', async (c) => {
    const path = c.req.path;
    if (path !== projectBase && (!path.startsWith(`${projectBase}/`) || !projectOperations.test(path.slice(projectBase.length)))) return c.notFound();
    // The engine dispatches tokenized requests a second time against its own unprefixed routes.
    const url = new URL(c.req.url);
    url.pathname = url.pathname.slice('/api'.length);
    const response = await engine.fetch(new Request(url, {
      method: c.req.method,
      headers: c.req.raw.headers,
      body: c.req.raw.body,
      duplex: 'half',
    }));
    if (runtimePrefix && path.startsWith(`${projectBase}/preview/~`) && response.ok && response.headers.get('content-type')?.includes('text/html')) {
      const html = await response.text();
      const base = `${projectBase}/preview/~`;
      const headers = new Headers(response.headers);
      headers.delete('content-length');
      return new Response(html.replaceAll(base, `${runtimePrefix}${base}`), { status: response.status, headers });
    }
    if (path !== projectBase || !response.ok || c.req.method !== 'GET') return response;
    const { id, title, files, compositions } = await response.json();
    return c.json({ id, title, files, compositions });
  });
  return { app: editor, close: () => history.closeAll() };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [projectDir, rawPort = '34891'] = process.argv.slice(2);
  const port = Number(rawPort);
  if (!projectDir || !Number.isInteger(port) || port < 1024 || port > 65535) {
    console.error('Usage: pnpm start <project directory> [port]');
    process.exitCode = 1;
  } else {
    try {
      await lstat(fileURLToPath(new URL('index.html', bundled)));
      const { app, close } = await openEditor({ projectDir, port });
      const server = serve({ fetch: app.fetch, hostname: host, port }, () => {
        console.log(`Video Studio: http://${host}:${port}/`);
      });
      for (const signal of ['SIGINT', 'SIGTERM']) {
        process.once(signal, () => {
          server.close();
          void close().catch((error) => {
            console.error(`Cannot close project history: ${error.message}`);
            process.exitCode = 1;
          });
        });
      }
    } catch (error) {
      console.error(`Cannot start Video Studio: ${error.message}`);
      process.exitCode = 1;
    }
  }
}
