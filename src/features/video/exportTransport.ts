import { readBoot } from "@cadence/app-kit";
import type { DisplayScope } from "../../bridge/scope";
import { clientFor, notifyWritten } from "../../bridge/services";
import type { AuditEventProfile, VideoRenderProfile } from "../../domain/video";

const REQUEST = "cadence-video-export.v1";
const RESULT = "cadence-video-export-result.v1";
const SHA = /^[a-f0-9]{64}$/u;
const OWNER = /^usr_[a-zA-Z0-9-]{1,64}$/u;
const MAX_BYTES = 15 * 1024 * 1024;
const MIME = "video/mp4";
export interface ExportReceipt { path: string; sha256: string; size: number; mime: typeof MIME; }

type Upload = { op: "store"; bytes: ArrayBuffer };
type Transfer = ({ op: "lookup" } | Upload | { op: "download"; sha256: string }) & {
  owner: string; projectKey: string; snapshotKey: string;
};
type Answer = { owner: string; receipt: ExportReceipt | null };

export async function getExportDigest(bytes: ArrayBuffer | Uint8Array<ArrayBuffer>): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
}

export function getExportKey(snapshot: string): Promise<string> {
  return getExportDigest(new TextEncoder().encode(snapshot));
}

export class ExportTransportError extends Error {
  constructor(readonly code: string) { super(code); }
}

export const exportPath = (owner: string, projectKey: string, snapshotKey: string) =>
  `users/${owner}/video-exports/${projectKey}/${snapshotKey}.mp4`;

export async function getExportOwner(signal: AbortSignal): Promise<string> {
  return (await askHost({ op: "scope" }, signal)).owner;
}

export async function transferExport(request: Transfer, signal: AbortSignal): Promise<ExportReceipt | null> {
  return (await askHost(request, signal)).receipt;
}

function askHost(request: Transfer | { op: "scope" }, signal: AbortSignal): Promise<Answer> {
  signal.throwIfAborted();
  const origin = readBoot(document, "video-studio").parent_origin;
  if (!origin || window.parent === window) return Promise.reject(new ExportTransportError("unavailable"));
  const requestId = crypto.randomUUID();
  const parent = window.parent;
  const message = { type: REQUEST, requestId, ...request };
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      window.removeEventListener("message", reply);
      signal.removeEventListener("abort", abort);
    };
    const fail = (code: string) => { cleanup(); reject(new ExportTransportError(code)); };
    const abort = () => { cleanup(); reject(signal.reason); };
    const reply = (event: MessageEvent) => {
      if (event.source !== parent || event.origin !== origin || event.data?.type !== RESULT || event.data.requestId !== requestId) return;
      const { ok, owner, receipt, code } = event.data;
      if (ok !== true) { fail(typeof code === "string" ? code : "unavailable"); return; }
      if (typeof owner !== "string" || !OWNER.test(owner) || (request.op !== "scope" && owner !== request.owner)) {
        fail("invalid"); return;
      }
      if (receipt === null && (request.op === "lookup" || request.op === "scope")) {
        cleanup(); resolve({ owner, receipt: null }); return;
      }
      if (request.op === "scope" || !receipt ||
        receipt.path !== exportPath(owner, request.projectKey, request.snapshotKey) ||
        typeof receipt.sha256 !== "string" || !SHA.test(receipt.sha256) || receipt.mime !== MIME ||
        !Number.isSafeInteger(receipt.size) || receipt.size < 32 || receipt.size > MAX_BYTES ||
        (request.op === "download" && receipt.sha256 !== request.sha256)) { fail("invalid"); return; }
      cleanup();
      resolve({ owner, receipt: { path: receipt.path, sha256: receipt.sha256, size: receipt.size, mime: MIME } });
    };
    const timer = window.setTimeout(() => fail("unavailable"), request.op === "store" ? 90_000 : 20_000);
    window.addEventListener("message", reply);
    signal.addEventListener("abort", abort, { once: true });
    try {
      parent.postMessage(message, origin, request.op === "store" ? [request.bytes] : []);
    } catch {
      fail("unavailable");
    }
  });
}

export async function recordExport(scope: DisplayScope, projectKey: string, snapshotKey: string, receipt: ExportReceipt): Promise<void> {
  const recordId = await getExportKey(receipt.path);
  const timestamp = new Date().toISOString();
  const render: VideoRenderProfile = {
    render_key: recordId, snapshot_key: snapshotKey, project_key: projectKey,
    tier: "hybrid", preset: "portrait-720p", status: "ready", wiki_path: receipt.path,
    sha256: receipt.sha256, size_bytes: receipt.size, cost_micros: 0, rendered_at: timestamp,
  };
  const audit: AuditEventProfile = {
    event_key: recordId, project_key: projectKey, event_kind: "render_registered",
    actor: "owner", summary: "Registered a verified portrait MP4 export.", recorded_at: timestamp,
  };
  const call = clientFor(scope);
  try {
    await call("records.batch", { items: [
      { table: "video_renders", record_id: recordId, profile: render },
      { table: "audit_events", record_id: recordId, profile: audit },
    ] });
  } catch {
    // A lost or duplicate batch reply does not authorize creating another row.
    const confirmed = await call("records.show", { table: "video_renders", record_id: recordId }).catch(() => null) as { record?: { profile?: Partial<VideoRenderProfile> } } | null;
    const old = confirmed?.record?.profile;
    if (!old || old.status !== "ready" || old.wiki_path !== receipt.path || old.sha256 !== receipt.sha256 || old.size_bytes !== receipt.size || old.project_key !== projectKey || old.snapshot_key !== snapshotKey) throw new ExportTransportError("unavailable");
  }
  notifyWritten();
}
