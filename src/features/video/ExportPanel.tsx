import { Button, Notice } from "@cadence/screen-ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { useScope } from "../../bridge/scope";
import type { StoredRecord, VideoProjectProfile, VideoRenderProfile, VideoSceneProfile } from "../../domain/video";
import { createComposition, renderComposition } from "./composition";
import { ExportTransportError, exportPath, getExportDigest, getExportKey, getExportOwner, recordExport, transferExport } from "./exportTransport";
import { useLocale } from "./locale";
import { readApprovedClip } from "./mediaArtifact";

type Stage = "checking" | "rendering" | "storing" | "downloading";
type Task = { key: string; stage: Stage; percent?: number };
type ExportAction = { type: "preview" | "export" | "recover" } | { type: "download"; key: string; sha256: string };
type Preview = { key: string; blob: Blob; url: string; playable: boolean };

export function ExportPanel({ project, scenes, renders, disabled, readOnly, active, onSaved }: {
  project: StoredRecord<VideoProjectProfile>;
  scenes: StoredRecord<VideoSceneProfile>[];
  renders: StoredRecord<VideoRenderProfile>[];
  disabled: boolean;
  readOnly: boolean;
  active: boolean;
  onSaved: () => void;
}) {
  const { t } = useLocale();
  const scope = useScope();
  const composition = useMemo(() => {
    try { return createComposition(project, scenes); } catch { return null; }
  }, [project, scenes]);
  const sourceKey = composition?.key;
  const [key, setKey] = useState<{ source: string; digest: string } | null>(null);
  const [task, setTask] = useState<Task | null>(null);
  const [failure, setFailure] = useState<{ key: string; code: string } | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [owner, setOwner] = useState<string | false | null>(null);
  const [attempt, setAttempt] = useState(0);
  const previewUrl = useRef<string | null>(null);
  const controller = useRef<AbortController | null>(null);
  const digest = key?.source === sourceKey ? key?.digest : undefined;
  const projectKey = project.profile.project_key;
  const visibleRenders = renders.filter(({ profile }) => !profile.snapshot_key ||
    (owner && profile.wiki_path === exportPath(owner, projectKey, profile.snapshot_key)));
  const current = digest && visibleRenders.some(row => row.profile.snapshot_key === digest && row.profile.status === "ready");
  const latest = task?.key === (sourceKey ?? project.id) ? task : null;
  const currentPreview = preview?.key === sourceKey && preview && previewUrl.current === preview.url ? preview : null;

  const discardPreview = () => {
    if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
    previewUrl.current = null;
    setPreview(null);
  };

  useEffect(() => {
    if (!active || readOnly) return;
    const effect = new AbortController();
    void getExportOwner(effect.signal).then(subject => {
      if (!effect.signal.aborted) setOwner(subject);
    }).catch(() => { if (!effect.signal.aborted) setOwner(false); });
    return () => effect.abort();
  }, [active, readOnly, attempt, scope?.scope.installId, scope?.scope.digest]);

  useEffect(() => {
    if (!sourceKey) return;
    const effect = new AbortController();
    void getExportKey(sourceKey).then(digest => {
      if (!effect.signal.aborted) setKey({ source: sourceKey, digest });
    }).catch(() => { if (!effect.signal.aborted) setFailure({ key: sourceKey, code: "unavailable" }); });
    return () => {
      effect.abort();
      controller.current?.abort();
      if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
      previewUrl.current = null;
    };
  }, [sourceKey, scope?.scope.installId, scope?.scope.digest]);

  const perform = async (action: ExportAction) => {
    const download = action.type === "download" ? action : null;
    if (readOnly || controller.current || !scope) return;
    if (!download && (disabled || !composition || !digest)) return;
    if (action.type !== "preview" && !owner) return;
    if (action.type === "export" && !currentPreview?.playable) return;
    const key = sourceKey ?? project.id;
    const operation = new AbortController();
    controller.current = operation;
    const { signal } = operation;
    setFailure(null);
    setTask({ key, stage: download ? "downloading" : action.type === "preview" ? "rendering" : "checking" });
    try {
      if (action.type === "preview" && composition) {
        let lastPercent = -1;
        const blob = await renderComposition(composition, ref => readApprovedClip(ref), {
          signal,
          onProgress: (done, total) => {
            const percent = Math.floor(done * 100 / total);
            if (percent !== lastPercent) { lastPercent = percent; setTask({ key, stage: "rendering", percent }); }
          },
        });
        signal.throwIfAborted();
        discardPreview();
        const url = URL.createObjectURL(blob);
        previewUrl.current = url;
        setPreview({ key, blob, url, playable: false });
      } else if (owner) {
        if (download) {
          await transferExport({ op: "download", owner, projectKey, snapshotKey: download.key, sha256: download.sha256 }, signal);
        } else if (digest) {
          const target = { owner, projectKey, snapshotKey: digest };
          let receipt = await transferExport({ op: "lookup", ...target }, signal);
          if (action.type === "export" && currentPreview) {
            const bytes = await currentPreview.blob.arrayBuffer();
            const expected = await getExportDigest(bytes);
            if (receipt && receipt.sha256 !== expected) throw new ExportTransportError("conflict");
            if (!receipt) {
              setTask({ key, stage: "storing" });
              receipt = await transferExport({ op: "store", ...target, bytes }, signal);
              if (receipt?.sha256 !== expected) throw new ExportTransportError("invalid");
            }
          }
          if (!receipt) throw new ExportTransportError("unavailable");
          signal.throwIfAborted();
          await recordExport(scope.scope, projectKey, digest, receipt);
          if (!signal.aborted) {
            if (action.type === "recover") discardPreview();
            onSaved();
          }
        }
      }
    } catch (error) {
      if (!signal.aborted) {
        const code = error instanceof ExportTransportError ? error.code : "render_failed";
        if (code === "denied") setOwner(false);
        setFailure({ key, code });
      }
    } finally {
      controller.current = null;
      setTask(null);
    }
  };
  const currentFailure = failure?.key === (sourceKey ?? project.id) ? failure.code : null;

  return <div className="vs-stack">
    {!readOnly && <div className="vs-info-box">
      <strong>{t("exportTitle")}</strong>
      <div className="vs-muted">{t("exportSpec")}</div>
      {disabled ? <Notice>{t("exportSaveFirst")}</Notice> : !composition && <Notice>{t("exportUnsupported")}</Notice>}
      {latest && <div role="status">{t(latest.stage === "checking" ? "exportChecking" : latest.stage === "rendering" ? "exportRendering" : latest.stage === "storing" ? "exportStoring" : "exportDownloading", { percent: latest.percent ?? 0 })}</div>}
      {(currentFailure || owner === false) && <Notice>{t(currentFailure === "render_failed" ? "exportFailed" : currentFailure === "conflict" ? "exportConflict" : "exportHostError")}</Notice>}
      {owner === false && <Button size="sm" variant="secondary" onClick={() => { setFailure(null); setOwner(null); setAttempt(n => n + 1); }}>{t("exportRetryAccess")}</Button>}
      {currentPreview && <video key={currentPreview.url} src={currentPreview.url} controls playsInline preload="auto" className="vs-export-preview" aria-label={t("exportPreview")}
        onCanPlay={() => setPreview(value => value?.url === currentPreview.url && !value.playable ? { ...value, playable: true } : value)}
        onError={() => { discardPreview(); setFailure({ key: currentPreview.key, code: "render_failed" }); }} />}
      {!currentPreview && <Button size="sm" variant="secondary" disabled={disabled || !digest || !!task} onClick={() => void perform({ type: "preview" })}>{t("exportPreview")}</Button>}
      {!current && <Button size="sm" variant="primary" disabled={disabled || !owner || !currentPreview?.playable || !!task} onClick={() => void perform({ type: "export" })}>{t("exportStart")}</Button>}
      {!current && currentFailure === "conflict" && <Button size="sm" variant="secondary" disabled={disabled || !owner || !!task} onClick={() => void perform({ type: "recover" })}>{t("exportUseSaved")}</Button>}
    </div>}
    <div className="vs-info-box">
      <strong>{t("renderHistory")}</strong>
      {!visibleRenders.length && <Notice>{t("noRenders")}</Notice>}
      {visibleRenders.map(({ id, profile }) => (
        <div key={id} className="vs-render-row">
          <span>{profile.snapshot_key ? t("exportPreset") : profile.preset} · {profile.snapshot_key === digest ? t("exportCurrent") : t("exportPrior")}</span>
          <span className="vs-muted num">{profile.status === "ready" && `${(profile.size_bytes / 1048576).toFixed(1)} MiB`}</span>
          {!readOnly && profile.status === "ready" && profile.snapshot_key && <Button size="sm" variant="secondary" disabled={!!task} onClick={() => { if (profile.snapshot_key) void perform({ type: "download", key: profile.snapshot_key, sha256: profile.sha256 }); }}>{t("exportDownload")}</Button>}
          {!profile.snapshot_key && profile.wiki_path && <span className="vs-muted">{profile.wiki_path}</span>}
        </div>
      ))}
    </div>
  </div>;
}
