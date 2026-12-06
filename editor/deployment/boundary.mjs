export const EDITOR_ORIGIN = 'https://video-editor-demo.agenticos.hk';
export const BOARD_ORIGIN = 'https://demo-company.cadencecloud.app';
export const RELAY_HOST = 'video-editor-board.internal';

export async function relayBoard(request, fetchImpl = fetch) {
  const url = new URL(request.url);
  const session = url.pathname === '/api/video-editor/session' && ['GET', 'POST'].includes(request.method);
  const revision = url.pathname === '/api/video-editor/revision' && ['GET', 'PUT'].includes(request.method);
  const blob = /^\/api\/video-editor\/blobs\/[a-f0-9]{64}$/.test(url.pathname) && ['GET', 'PUT'].includes(request.method);
  if (url.protocol !== 'http:' || url.host !== RELAY_HOST || url.search || url.hash || !(session || revision || blob)) return new Response('Forbidden', { status: 403 });
  const headers = new Headers();
  for (const name of ['authorization', 'content-type', 'content-length', 'if-match']) {
    const value = request.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  if (session && request.method === 'POST') headers.set('origin', EDITOR_ORIGIN);
  const target = new Request(BOARD_ORIGIN + url.pathname, { method: request.method, headers, body: request.body, redirect: 'manual', duplex: 'half' });
  const response = await fetchImpl(target);
  if (response.status >= 300 && response.status < 400) return new Response('Unexpected board redirect', { status: 502 });
  return response;
}

export function ingressRequest(request) {
  const url = new URL(request.url);
  if (url.protocol !== 'https:' || url.host !== 'video-editor-demo.agenticos.hk' || request.headers.get('host') !== 'video-editor-demo.agenticos.hk') return null;
  const headers = new Headers(request.headers);
  for (const name of [...headers.keys()]) {
    if (name === 'forwarded' || name.startsWith('x-forwarded-') || name.startsWith('cf-') || name === 'x-real-ip') headers.delete(name);
  }
  headers.set('host', 'video-editor-demo.agenticos.hk');
  return new Request(request, { headers });
}
