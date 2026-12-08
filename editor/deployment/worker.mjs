import { DurableObject, WorkerEntrypoint } from 'cloudflare:workers';
import { RELAY_HOST, relayBoard, routeRequest } from './boundary.mjs';

const PORT = 8080;
const STARTUP_TIMEOUT_MS = 75_000;
const INACTIVITY_TIMEOUT_MS = 10 * 60_000;

export class BoardRelay extends WorkerEntrypoint {
  fetch(request) { return relayBoard(request); }
}

export class EditorContainer extends DurableObject {
  async fetch(request) {
    const exportEnabled = request.headers.get('x-editor-export-enabled') === 'true';
    this.starting ??= this.ensureReady(exportEnabled).finally(() => { this.starting = null; });
    await this.starting;
    // The board uses HTTPS; the private container listener speaks HTTP.
    const url = new URL(request.url);
    url.protocol = 'http:';
    url.host = 'container';
    const forwarded = new Request(url, request);
    forwarded.headers.delete('host');
    return this.ctx.container.getTcpPort(PORT).fetch(forwarded);
  }

  async ensureReady(exportEnabled) {
    const container = this.ctx.container;
    if (!container) throw new Error('Container unavailable');
    if (!container.running) {
      this.inactivityConfigured = false;
      await container.interceptOutboundHttp(RELAY_HOST, this.ctx.exports.BoardRelay);
      container.start({
        image: container.images.base, instance: exportEnabled ? 'basic' : 'lite', enableInternet: false,
        env: { BOARD_RELAY: 'true', EDITOR_EXPORT_CAPACITY: String(exportEnabled) },
      });
    }
    // The editor session lives in this process. Cloudflare drops the idle
    // timeout when its Durable Object restarts, even if the process is warm.
    if (!this.inactivityConfigured) {
      await container.setInactivityTimeout(INACTIVITY_TIMEOUT_MS);
      this.inactivityConfigured = true;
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
