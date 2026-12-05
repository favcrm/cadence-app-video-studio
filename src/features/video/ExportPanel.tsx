import { Button, Notice } from "@cadence/screen-ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { useScope } from "../../bridge/scope";
import type { StoredRecord, VideoProjectProfile, VideoRenderProfile, VideoSceneProfile } from "../../domain/video";
import { createComposition, renderComposition } from "./composition";
import { ExportTransportError, getExportKey, recordExport, transferExport } from "./exportTransport";
import { useLocale } from "./locale";
import { readApprovedClip } from "./mediaArtifact";

type Stage = "checking" | "rendering" | "storing" | "downloading";
type Task = { key: string; stage: Stage; percent?: number };
type ExportAction = { type: "preview" | "export" } | { type: "download"; key: string; sha256: string };

export function ExportPanel({ project, scenes, renders, disabled, readOnly, onSaved }: {
  project: StoredRecord<VideoProjectProfile>;
  scenes: StoredRecord<VideoSceneProfile>[];
  renders: StoredRecord<VideoRenderProfile>[];
  disabled: boolean;
  readOnly: boolean;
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
  const [preview, setPreview] = useState<{ key: string; blob: Blob; url: string } | null>(null);
  const previewUrl = useRef<string | null>(null);
  const controller = useRef<AbortController | null>(null);
  const digest = key?.source === sourceKey ? key?.digest : undefined;
  const current = renders.find(row => row.profile.snapshot_key === digest && row.profile.status === "ready" && digest);
  const latest = task?.key === sourceKey ? task : null;
  const currentPreview = preview?.key === sourceKey && preview && previewUrl.current === preview.url ? preview : null;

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
    if (readOnly || controller.current || !scope || (!download && (disabled || !composition || !digest))) return;
    const key = sourceKey ?? project.id;
    const operation = new AbortController();
    controller.current = operation;
    const { signal } = operation;
    const projectKey = project.profile.project_key;
    setFailure(null);
    setTask({ key, stage: download ? "downloading" : action.type === "preview" ? "rendering" : "checking" });
    try {
      if (download) {
        await transferExport(projectKey, download.key, { op: "download", sha256: download.sha256 }, signal);
      } else if (composition && digest) {
        let receipt = action.type === "export" ? await transferExport(projectKey, digest, { op: "lookup" }, signal) : null;
        if (!receipt) {
          let blob = currentPreview?.blob ?? null;
          if (!blob) {
            setTask({ key, stage: "rendering", percent: 0 });
            let lastPercent = -1;
            blob = await renderComposition(composition, ref => readApprovedClip(ref), {
              signal,
              onProgress: (done, total) => {
                const percent = Math.floor(done * 100 / total);
                if (percent !== lastPercent) { lastPercent = percent; setTask({ key, stage: "rendering", percent }); }
              },
            });
            signal.throwIfAborted();
            if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
            const url = URL.createObjectURL(blob);
            previewUrl.current = url;
            setPreview({ key, blob, url });
          }
          if (action.type === "preview") return;
          setTask({ key, stage: "storing" });
          const bytes = await blob.arrayBuffer();
          receipt = await transferExport(projectKey, digest, { op: "store", bytes }, signal);
        }
        if (!receipt) throw new ExportTransportError("unavailable");
        signal.throwIfAborted();
        await recordExport(scope.scope, projectKey, digest, receipt);
        if (!signal.aborted) onSaved();
      }
    } catch (error) {
      if (!signal.aborted) setFailure({ key, code: error instanceof ExportTransportError ? error.code : "render_failed" });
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
      {currentFailure && <Notice>{t(currentFailure === "render_failed" ? "exportFailed" : currentFailure === "conflict" ? "exportConflict" : "exportHostError")}</Notice>}
      {currentPreview && <video src={currentPreview.url} controls playsInline preload="metadata" className="vs-export-preview" aria-label={t("exportPreview")} />}
      {!currentPreview && <Button size="sm" variant="secondary" disabled={disabled || !digest || !!task} onClick={() => void perform({ type: "preview" })}>{t("exportPreview")}</Button>}
      {!current && <Button size="sm" variant="primary" disabled={disabled || !digest || !!task} onClick={() => void perform({ type: "export" })}>{t("exportStart")}</Button>}
    </div>}
    <div className="vs-info-box">
      <strong>{t("renderHistory")}</strong>
      {!renders.length && <Notice>{t("noRenders")}</Notice>}
      {renders.map(({ id, profile }) => (
        <div key={id} className="vs-render-row">
          <span>{profile.preset} · {profile.snapshot_key === digest ? t("exportCurrent") : t("exportPrior")}</span>
          <span className="vs-muted num">{profile.status === "ready" && `${(profile.size_bytes / 1048576).toFixed(1)} MiB`}</span>
          {!readOnly && profile.status === "ready" && profile.snapshot_key && <Button size="sm" variant="secondary" disabled={!!task} onClick={() => { if (profile.snapshot_key) void perform({ type: "download", key: profile.snapshot_key, sha256: profile.sha256 }); }}>{t("exportDownload")}</Button>}
          {!profile.snapshot_key && profile.wiki_path && <span className="vs-muted">{profile.wiki_path}</span>}
        </div>
      ))}
    </div>
  </div>;
}
