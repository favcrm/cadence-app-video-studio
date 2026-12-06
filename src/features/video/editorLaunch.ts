import { readBoot } from "@cadence/app-kit";

export function requestEditorLaunch(projectId: string | null, signal: AbortSignal): Promise<boolean> {
  const origin = readBoot(document, "video-studio").parent_origin;
  const parent = window.parent;
  if (signal.aborted || !origin || parent === window) return Promise.resolve(false);
  const requestId = crypto.randomUUID();
  return new Promise((resolve) => {
    const finish = (ok: boolean) => {
      window.clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      window.removeEventListener("message", receive);
      resolve(ok);
    };
    const abort = () => finish(false);
    const receive = (event: MessageEvent) => {
      const data = event.data;
      if (event.source === parent && event.origin === origin && data?.type === "cadence-video-editor-result.v1" && data.requestId === requestId) finish(data.ok === true);
    };
    const timer = window.setTimeout(abort, 5000);
    window.addEventListener("message", receive);
    signal.addEventListener("abort", abort, { once: true });
    parent.postMessage({ type: "cadence-video-editor.v1", requestId, projectId }, origin);
  });
}
