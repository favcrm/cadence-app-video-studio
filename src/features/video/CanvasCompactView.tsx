import { Button, Field, Notice } from "@cadence/screen-ui";
import { useEffect, useState } from "react";
import type { StoredRecord, VideoProjectProfile, VideoSceneProfile } from "../../domain/video";
import { projectTotalDs } from "../../domain/video";
import { useLocale } from "./locale";
import { SceneStage } from "./SceneStage";

interface CanvasCompactViewProps {
  project: StoredRecord<VideoProjectProfile>;
  scenes: StoredRecord<VideoSceneProfile>[];
  brandAccent: string;
  readOnly: boolean;
  saving: boolean;
  onSaveScene: (scene: StoredRecord<VideoSceneProfile>, patch: Partial<VideoSceneProfile>) => Promise<void>;
  onOpenFullStudio: () => void;
}

export function CanvasCompactView({
  project,
  scenes,
  brandAccent,
  readOnly,
  saving,
  onSaveScene,
  onOpenFullStudio,
}: CanvasCompactViewProps) {
  const { t } = useLocale();
  const [sceneIdx, setSceneIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [playheadDs, setPlayheadDs] = useState(0);
  const activeScene = scenes[sceneIdx] ?? scenes[0] ?? null;

  const [hook, setHook] = useState(activeScene?.profile.hook ?? "");
  const [caption, setCaption] = useState(activeScene?.profile.caption ?? "");
  const [durationDs, setDurationDs] = useState(activeScene?.profile.duration_ds ?? 40);

  useEffect(() => {
    setHook(activeScene?.profile.hook ?? "");
    setCaption(activeScene?.profile.caption ?? "");
    setDurationDs(activeScene?.profile.duration_ds ?? 40);
  }, [activeScene?.id, activeScene?.revision]);

  const totalDs = projectTotalDs(scenes.map((s) => s.profile));

  useEffect(() => {
    if (!playing || scenes.length === 0) return;
    const timer = setInterval(() => {
      setPlayheadDs((prev) => {
        const next = prev + 2;
        if (next >= totalDs) {
          setPlaying(false);
          setSceneIdx(0);
          return 0;
        }
        let acc = 0;
        for (let i = 0; i < scenes.length; i++) {
          acc += scenes[i].profile.duration_ds;
          if (next <= acc) {
            setSceneIdx(i);
            break;
          }
        }
        return next;
      });
    }, 200);
    return () => clearInterval(timer);
  }, [playing, scenes, totalDs]);

  const previewScene = activeScene
    ? { ...activeScene.profile, hook, caption, duration_ds: durationDs }
    : null;

  return (
    <div className="vs-canvas-shell">
      <div className="vs-canvas-head">
        <div>
          <span className="vs-chip num">
            {readOnly ? t("canvasPreviewMode") : t("canvasEditMode")}
          </span>
          <h2 className="vs-canvas-title">{project.profile.title}</h2>
        </div>
        <Button size="sm" variant="secondary" onClick={onOpenFullStudio}>
          {t("openFullStudio")} →
        </Button>
      </div>

      <SceneStage
        aspect={project.profile.aspect}
        scene={previewScene}
        sceneIndex={sceneIdx}
        totalScenes={scenes.length}
        totalDs={totalDs}
        playheadDs={playheadDs}
        playing={playing}
        safeZone={true}
        captionStyle={project.profile.caption_style}
        captionPos={project.profile.caption_pos}
        brandSlug={project.profile.brand_slug}
        brandAccent={brandAccent}
        compact
        onTogglePlay={() => setPlaying((p) => !p)}
        onPrevScene={() => setSceneIdx((i) => Math.max(0, i - 1))}
        onNextScene={() => setSceneIdx((i) => Math.min(scenes.length - 1, i + 1))}
      />

      <div className="vs-scene-pills" role="tablist" aria-label="Scenes">
        {scenes.map((s, idx) => (
          <button
            key={s.id}
            type="button"
            className={`vs-scene-pill ${idx === sceneIdx ? "is-active" : ""}`}
            onClick={() => setSceneIdx(idx)}
          >
            <span>{s.profile.title}</span>
            <span className="num">{(s.profile.duration_ds / 10).toFixed(1)}s</span>
          </button>
        ))}
      </div>

      {readOnly ? (
        <Notice state="read-only">{t("canvasReadOnlyNote")}</Notice>
      ) : (
        activeScene && (
          <form
            className="vs-canvas-edit"
            onSubmit={(e) => {
              e.preventDefault();
              void onSaveScene(activeScene, { hook, caption, duration_ds: durationDs });
            }}
          >
            <Field label={t("hookHeading")}>
              {(props) => (
                <input
                  {...props}
                  type="text"
                  className="field"
                  value={hook}
                  maxLength={40}
                  onChange={(e) => setHook(e.target.value)}
                />
              )}
            </Field>
            <Field label={t("timedCaption")}>
              {(props) => (
                <textarea
                  {...props}
                  className="field"
                  rows={2}
                  value={caption}
                  maxLength={90}
                  onChange={(e) => setCaption(e.target.value)}
                />
              )}
            </Field>
            <div className="vs-canvas-edit-foot">
              <label className="vs-inline-range">
                <span>
                  {t("durationLabel")}: {(durationDs / 10).toFixed(1)}s
                </span>
                <input
                  type="range"
                  min={15}
                  max={100}
                  step={5}
                  value={durationDs}
                  onChange={(e) => setDurationDs(Number(e.target.value))}
                />
              </label>
              <Button type="submit" size="sm" variant="primary" disabled={saving}>
                {saving ? t("saving") : t("saveScene")}
              </Button>
            </div>
          </form>
        )
      )}
    </div>
  );
}
