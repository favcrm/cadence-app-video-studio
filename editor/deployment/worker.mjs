import { DurableObject, WorkerEntrypoint } from 'cloudflare:workers';
import { RELAY_HOST, relayBoard, routeRequest } from './boundary.mjs';

const PORT = 8080;
const STARTUP_TIMEOUT_MS = 30_000;

export class BoardRelay extends WorkerEntrypoint {
  fetch(request) { return relayBoard(request); }
}

export class EditorContainer extends DurableObject {
  async fetch(request) {
    this.starting ??= this.ensureReady().finally(() => { this.starting = null; });
    await this.starting;
    // The board uses HTTPS; the private container listener speaks HTTP.
    const url = new URL(request.url);
    url.protocol = 'http:';
    url.host = 'container';
    const forwarded = new Request(url, request);
    forwarded.headers.delete('host');
    return this.ctx.container.getTcpPort(PORT).fetch(forwarded);
  }

  async ensureReady() {
    const container = this.ctx.container;
    if (!container) throw new Error('Container unavailable');
    if (!container.running) {
      await container.interceptOutboundHttp(RELAY_HOST, this.ctx.exports.BoardRelay);
      container.start({ image: container.images.base, instance: 'lite', enableInternet: false, env: { BOARD_RELAY: 'true' } });
    }
    const port = container.getTcpPort(PORT);
    const deadline = Date.now() + STARTUP_TIMEOUT_MS;
    let failure;
    while (container.running && Date.now() < deadline) {
      try {
        const response = await port.fetch('http://container/health', { signal: AbortSignal.timeout(1000) });
        await response.body?.cancel();
        if (response.status === 204) return;
        failure = new Error(`Health endpoint returned ${response.status}`);
      } catch (error) {
        failure = error;
      }
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    throw new Error(`Editor container did not become ready on port ${PORT}`, { cause: failure });
  }
}

export default {
  fetch(request, env) { return routeRequest(request, env); },
};
