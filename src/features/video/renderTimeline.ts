import { getHyperframeRuntimeScript } from "@hyperframes/core/runtime-script";

interface TimelineLayout {
  fps: number;
  totalFrames: number;
  scenes: readonly { startFrame: number; frames: number }[];
}

interface FrameSelection { sceneIndex: number; sceneFrame: number }
export interface RenderTimeline {
  seek(frame: number): Promise<FrameSelection>;
  close(): void;
}

// The bundled runtime runs in a separate opaque document. Only numeric scene
// windows and seeks cross the port. It receives no text, media or host bridge.
const driver = `
const clips = Array.from(document.querySelectorAll('.clip'));
let mounted = false;
window.addEventListener('message', event => {
  if (mounted || event.source !== parent || event.data !== 'render-timeline' || event.ports.length !== 1) return;
  mounted = true;
  const port = event.ports[0];
  function start() {
    const player = window.__player;
    if (window.__hfStartupError) { port.postMessage(null); return; }
    if (!player?.renderSeek || !window.__renderReady) {
      setTimeout(start, 16);
      return;
    }
    port.onmessage = ({data: seconds}) => {
      try {
        player.renderSeek(seconds, {exact: true});
        port.postMessage({
          seconds: player.getTime(),
          sceneIndex: clips.findIndex(clip => getComputedStyle(clip).visibility === 'visible'),
        });
      } catch { port.postMessage(null); }
    };
    port.postMessage(true);
  }
  start();
});`;

export async function openRenderTimeline(layout: TimelineLayout, signal?: AbortSignal): Promise<RenderTimeline> {
  signal?.throwIfAborted();
  const { fps, totalFrames, scenes } = layout;
  const clips = scenes.map(({ startFrame, frames }, i) =>
    `<div id="scene-${i}" class="clip" data-start="${startFrame / fps}" data-duration="${frames / fps}" data-track-index="0"></div>`).join("");
  const frame = document.createElement("iframe");
  frame.sandbox.add("allow-scripts");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.style.cssText = "position:fixed;width:1px;height:1px;opacity:0;pointer-events:none;border:0";
  frame.srcdoc = `<!doctype html><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'">
    <div data-composition-id="main" data-start="0" data-duration="${totalFrames / fps}" data-width="720" data-height="1280" data-no-timeline>${clips}</div>
    <script>${getHyperframeRuntimeScript().replace(/<\/script/gi, "<\\/script")}</script><script>${driver}</script>`;
  const { port1, port2 } = new MessageChannel();
  const close = () => { frame.remove(); port1.close(); port2.close(); };

  // The encoder requests one frame at a time. Keep one response in flight.
  function exchange(send: () => void): Promise<unknown> {
    signal?.throwIfAborted();
    return new Promise((resolve, reject) => {
      const finish = () => {
        clearTimeout(timeout);
        port1.onmessage = null;
        signal?.removeEventListener("abort", abort);
      };
      const fail = (error: unknown) => { finish(); reject(error); };
      const abort = () => fail(signal?.reason);
      const timeout = setTimeout(() => fail(new Error("The render timeline did not respond.")), 5_000);
      port1.onmessage = ({ data }) => { finish(); resolve(data); };
      signal?.addEventListener("abort", abort, { once: true });
      try { send(); } catch (error) { fail(error); }
    });
  }

  try {
    const ready = await exchange(() => {
      frame.addEventListener("load", () => frame.contentWindow?.postMessage("render-timeline", "*", [port2]), { once: true });
      document.body.append(frame);
    });
    if (ready !== true) throw new Error("The render timeline could not start.");
  } catch (error) {
    close();
    throw error;
  }

  return {
    async seek(outputFrame) {
      // Sample inside the frame so floating-point boundary rounding cannot reveal the previous clip.
      const result = await exchange(() => port1.postMessage((outputFrame + 0.25) / fps)) as { seconds: number; sceneIndex: number } | null;
      if (!result) throw new Error("The render timeline could not seek to this frame.");
      const { seconds, sceneIndex } = result;
      const scene = scenes[sceneIndex];
      const resolvedFrame = Math.floor(seconds * fps + 0.000001);
      const sceneFrame = resolvedFrame - (scene?.startFrame ?? 0);
      if (!scene || resolvedFrame !== outputFrame || sceneFrame < 0 || sceneFrame >= scene.frames) {
        throw new Error("The render timeline selected an invalid frame.");
      }
      return { sceneIndex, sceneFrame };
    },
    close,
  };
}
