import { Button, Field, Notice, Select } from "@cadence/screen-ui";
import { useEffect, useMemo, useRef, useState } from "react";
import type { StoredRecord, VideoSceneProfile } from "../../domain/video";
import { isMediaArtifactRef } from "../../domain/video";
import { useLocale } from "./locale";
import { readApprovedClip } from "./mediaArtifact";

export function ClipPicker({ scene, library, disabled, onSave }: {
  scene: StoredRecord<VideoSceneProfile>;
  library: StoredRecord<VideoSceneProfile>[];
  disabled: boolean;
  onSave: (scene: StoredRecord<VideoSceneProfile>, patch: Partial<VideoSceneProfile>) => Promise<void>;
}) {
  const { t } = useLocale();
  const [ref, setRef] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const operation = useRef<AbortController | null>(null);
  useEffect(() => () => operation.current?.abort(), []);
  const clips = useMemo(() => {
    const seen = new Set<string>();
    const options = [];
    for (const { profile } of library) {
      const ref = profile.media_ref;
      if (!ref || !isMediaArtifactRef(ref) || seen.has(ref)) continue;
      seen.add(ref);
      options.push({ value: ref, label: profile.title });
    }
    return options;
  }, [library]);
  const pick = async () => {
    if (disabled || operation.current) return;
    const mediaRef = ref.trim();
    if (!isMediaArtifactRef(mediaRef)) { setError(true); return; }
    const active = new AbortController();
    operation.current = active;
    setBusy(true);
    setError(false);
    try {
      if (!await readApprovedClip(mediaRef)) throw new Error("media unavailable");
      if (!active.signal.aborted) await onSave(scene, { source: "Upload R2", media_ref: mediaRef, video_model: null, asset_wiki_path: null, asset_sha256: null });
    } catch {
      if (!active.signal.aborted) setError(true);
    } finally {
      operation.current = null;
      if (!active.signal.aborted) setBusy(false);
    }
  };
  return <div className="vs-clip-status">
    <Field label={t("pickClipLabel")} disabled={disabled || busy}>
      {props => <Select id={props.id} disabled={disabled || busy} value={clips.some(clip => clip.value === ref) ? ref : ""} onChange={setRef} options={[{ value: "", label: t("pickClipEmpty") }, ...clips]} />}
    </Field>
    <Field label={t("pickClipRef")} disabled={disabled || busy}>
      {props => <input {...props} value={ref} onChange={event => { setRef(event.target.value); setError(false); }} spellCheck={false} autoComplete="off" />}
    </Field>
    <div className="vs-row">
      <Button type="button" size="sm" variant="secondary" disabled={disabled || busy || !ref.trim() || ref.trim() === scene.profile.media_ref} onClick={() => void pick()}>{t(busy ? "pickClipChecking" : "pickClipAttach")}</Button>
      {!!scene.profile.media_ref && <Button type="button" size="sm" variant="secondary" disabled={disabled || busy} onClick={() => void onSave(scene, { media_ref: null, source: "HyperFrames", video_model: null, asset_wiki_path: null, asset_sha256: null })}>{t("pickClipRemove")}</Button>}
    </div>
    {error && <Notice>{t("pickClipInvalid")}</Notice>}
  </div>;
}
