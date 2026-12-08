export const RELAY_HOST = 'video-editor-board.internal';

export function placementOrigin(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.origin === value && !url.username && !url.password ? value : null;
  } catch { return null; }
}

export async function relayBoard(request, fetchImpl = fetch) {
  const url = new URL(request.url);
  const origin = placementOrigin(request.headers.get('x-editor-board-origin'));
  const session = url.pathname === '/api/video-editor/session' && request.method === 'GET';
  const revision = url.pathname === '/api/video-editor/revision' && ['GET', 'PUT'].includes(request.method);
  const blob = /^\/api\/video-editor\/blobs\/[a-f0-9]{64}$/.test(url.pathname) && ['GET', 'PUT'].includes(request.method);
  if (url.protocol !== 'http:' || url.host !== RELAY_HOST || url.search || !origin || !(session || revision || blob)) return new Response('Forbidden', { status: 403 });
  const headers = new Headers();
  for (const name of ['authorization', 'content-type', 'content-length', 'if-match']) {
    const value = request.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  const target = new Request(origin + url.pathname, { method: request.method, headers, body: request.body, redirect: 'manual', duplex: 'half' });
  const response = await fetchImpl(target);
  return response.status >= 300 && response.status < 400 ? new Response('Unexpected board redirect', { status: 502 }) : response;
}

export async function routeRequest(request, env) {
  const url = new URL(request.url);
  if (url.origin !== 'https://video-editor-runtime.internal') return new Response('Not found', { status: 404 });
  let workspace = request.headers.get('x-editor-workspace');
  let origin = request.headers.get('x-editor-board-origin');
  let exportEnabled = false;
  if (url.pathname === '/health' && request.method === 'GET') {
    return typeof workspace === 'string' && workspace.length > 0 && workspace.length <= 256 && placementOrigin(origin)
      ? new Response(null, { status: 204 }) : new Response('Invalid placement', { status: 503 });
  }
  if (url.pathname === '/open' && request.method === 'POST') {
    const grant = await request.clone().json().catch(() => null);
    workspace = grant?.workspace;
    origin = grant?.board_origin;
    exportEnabled = grant?.export_mp4 === true;
  } else if (!/^\/runtime\/[a-f0-9]{48}\/.+/.test(url.pathname)) return new Response('Not found', { status: 404 });
  if (typeof workspace !== 'string' || !workspace || workspace.length > 256 || !placementOrigin(origin)) return new Response('Invalid placement', { status: 400 });
  const headers = new Headers(request.headers);
  headers.set('x-editor-workspace', workspace);
  headers.set('x-editor-board-origin', origin);
  headers.delete('x-editor-export-enabled');
  if (exportEnabled) headers.set('x-editor-export-enabled', 'true');
  return env.EDITOR_CONTAINER.getByName(workspace).fetch(new Request(request, { headers }));
}
