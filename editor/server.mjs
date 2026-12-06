import { serve } from '@hono/node-server';
import { bundleToSingleHtml } from '@hyperframes/core/compiler';
import { lintHyperframeHtml, lintProject } from '@hyperframes/lint';
import { createStudioApi, DEFAULT_HISTORY_ROOT, historyCache, openProjectHistory } from '@hyperframes/studio-server';
import { Hono } from 'hono';
import { createReadStream } from 'node:fs';
import { lstat, realpath } from 'node:fs/promises';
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

export async function openEditor({ projectDir, port, historyRoot = DEFAULT_HISTORY_ROOT }) {
  const dir = await realpath(projectDir);
  if (!(await lstat(join(dir, 'index.html'))).isFile()) throw new Error('Project must contain a regular index.html file.');
  const title = basename(dir);
  const project = { id: 'project', dir, title };
  const origin = `http://${host}:${port}`;
  const editor = new Hono();
  const localPreview = /^\/api\/projects\/project\/preview(?:\/|$)/;
  const publicPreviewScripts = /^\/(?:runtime\.js|animation\/gsap@3\.15\.0\/dist\/[\w-]+\.min\.js)$/;
  const projectOperations = /^\/api\/projects\/project\/(?:signature|files|file-mutations|gsap-animations|gsap-mutations(?:-batch|-rollback)?|gsap-mutation-capabilities|preview(?:-ticket)?|frame-token|lint|upload|duplicate-file|history|recovery-drafts|media\/metadata|image-thumbnail|waveform|peaks|pcm)(?:\/|$)/;
  const shellPolicy = [
    "default-src 'none'", "script-src 'self' 'wasm-unsafe-eval'", "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:", "font-src 'self' data:", "media-src 'self' blob: data:",
    "frame-src 'self' blob:", "worker-src 'self' blob:", "connect-src 'self'", "frame-ancestors 'none'",
    "base-uri 'none'", "form-action 'none'",
  ].join('; ');
  const previewPolicy = [
    'sandbox allow-scripts', "default-src 'none'", `script-src ${origin} 'unsafe-inline' blob:`,
    "style-src 'unsafe-inline'", `img-src ${origin} data: blob:`, `font-src ${origin} data:`,
    `media-src ${origin} blob: data:`, `connect-src ${origin}`, `frame-ancestors ${origin}`, `base-uri ${origin}`,
    "form-action 'none'",
  ].join('; ');

  editor.use(async (c, next) => {
    const request = c.req;
    if (new URL(request.url).origin !== origin || (request.header('host') ?? new URL(request.url).host) !== `${host}:${port}`) {
      return c.text('Not found', 404);
    }
    const read = request.method === 'GET' || request.method === 'HEAD';
    const preview = read && localPreview.test(request.path);
    const site = request.header('sec-fetch-site');
    if ((!read && request.header('origin') !== origin) ||
        (!preview && !publicPreviewScripts.test(request.path) && site && site !== 'same-origin' && site !== 'none')) {
      return c.text('Forbidden', 403);
    }
    await next();
    c.header('Referrer-Policy', 'no-referrer');
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Cache-Control', 'no-store');
    // Append instead of disabling any isolation supplied by the engine.
    c.header('Content-Security-Policy', preview ? previewPolicy : shellPolicy, { append: true });
  });

  editor.get('/', () => sendFile(fileURLToPath(new URL('index.html', bundled)), 'text/html; charset=utf-8'));
  editor.get('/editor-config.js', (c) => {
    c.header('Content-Type', 'text/javascript; charset=utf-8');
    return c.body(
      `globalThis.__VIDEO_STUDIO_PROJECT_TITLE__=${JSON.stringify(title)};\n` +
      `globalThis.__HF_STUDIO_ENV__=${JSON.stringify({
        VITE_STUDIO_OPAQUE_PREVIEW_ENABLED: true,
      })};\n` +
      'globalThis.__HF_CLI_TELEMETRY_DISABLED=true;',
    );
  });
  editor.get('/third-party-license', () => sendFile(license, 'text/plain; charset=utf-8'));
  editor.get('/assets/:name', (c) => {
    const name = c.req.param('name');
    const extension = /^(?:[\w-]+\.)+(js|css|woff2|svg|wasm)$/.exec(name)?.[1];
    return extension ? sendFile(fileURLToPath(new URL(`assets/${name}`, bundled)), mime[extension]) : c.notFound();
  });
  editor.get('/runtime.js', () => sendFile(runtime, mime.js));
  editor.get('/animation/:package/dist/:name', (c) => {
    if (c.req.param('package') !== 'gsap@3.15.0') return c.notFound();
    const name = c.req.param('name');
    return /^[\w-]+\.min\.js$/.test(name) ? sendFile(join(gsap, name), mime.js) : c.notFound();
  });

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
    runtimeUrl: '/runtime.js',
    gsapLocalRoot: '/animation',
    outsideAssetsAllowed: () => false,
    serverOrigin: () => origin,
    rendersDir: () => join(dir, 'renders'),
    startRender() { throw new Error('Export is not available in this editor.'); },
  }, { sandboxDirectOpens: true, refuseOtherSitesPlainFileLoads: true });

  editor.all('/api/*', async (c) => {
    const path = c.req.path;
    if (path !== '/api/projects/project' && !projectOperations.test(path)) return c.notFound();
    // The engine dispatches tokenized requests a second time against its own unprefixed routes.
    const url = new URL(c.req.url);
    url.pathname = url.pathname.slice('/api'.length);
    const response = await engine.fetch(new Request(url, {
      method: c.req.method,
      headers: c.req.raw.headers,
      body: c.req.raw.body,
      duplex: 'half',
    }));
    if (path !== '/api/projects/project' || !response.ok || c.req.method !== 'GET') return response;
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
