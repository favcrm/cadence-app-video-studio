import { DurableObject, WorkerEntrypoint } from 'cloudflare:workers';
import { BOARD_ORIGIN, EDITOR_ORIGIN, RELAY_HOST, ingressRequest, relayBoard } from './boundary.mjs';

export class BoardRelay extends WorkerEntrypoint {
  fetch(request) { return relayBoard(request); }
}

export class EditorContainer extends DurableObject {
  async fetch(request) {
    const safe = ingressRequest(request);
    if (!safe) return new Response('Not found', { status: 404 });
    this.starting ??= this.ensureReady().finally(() => { this.starting = null; });
    await this.starting;
    return this.ctx.container.getTcpPort(8080).fetch(safe);
  }

  async ensureReady() {
    const container = this.ctx.container;
    if (!container) throw new Error('Container unavailable');
    if (!container.running) {
      await container.interceptOutboundHttp(RELAY_HOST, this.ctx.exports.BoardRelay);
      container.start({ image: container.images.base, instance: 'lite', enableInternet: false, env: {
        EDITOR_ORIGIN, BOARD_ORIGIN, BOARD_RELAY: 'true', EDITOR_SERVICE_SECRET: this.env.EDITOR_SERVICE_SECRET,
      } });
    }
    const port = container.getTcpPort(8080);
    for (let i = 0; i < 50; i++) {
      try {
        const response = await port.fetch(new Request(`${EDITOR_ORIGIN}/launch`, { headers: { host: new URL(EDITOR_ORIGIN).host } }));
        if (response.ok) return;
      } catch { /* The port may not be ready yet. */ }
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    throw new Error('Container did not become ready');
  }
}

export default {
  fetch(request, env) {
    const safe = ingressRequest(request);
    if (!safe) return new Response('Not found', { status: 404 });
    return env.EDITOR_CONTAINER.getByName('demo').fetch(safe);
  },
};
