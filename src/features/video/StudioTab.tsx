import { Button, Field, Notice, Select } from "@cadence/screen-ui";
import { useEffect, useState } from "react";
import {
  fmtCostMicros,
  fmtDeciseconds,
  projectTotalDs,
  resolutionForAspect,
  type CaptionPos,
  type CaptionStyle,
  type SceneMotion,
  type SceneSource,
  type SceneTransition,
  type StoredRecord,
  type VideoAspect,
  type VideoProjectProfile,
  type VideoRenderProfile,
  type VideoSceneProfile,
} from "../../domain/video";
import { useLocale } from "./locale";
import { SceneStage } from "./SceneStage";

interface StudioTabProps {
  project: StoredRecord<VideoProjectProfile>;
  scenes: StoredRecord<VideoSceneProfile>[];
  renders: StoredRecord<VideoRenderProfile>[];
  brandAccent: string;
  readOnly: boolean;
  saving: boolean;
  onSaveProject: (project: StoredRecord<VideoProjectProfile>, patch: Partial<VideoProjectProfile>) => Promise<void>;
  onSaveScene: (scene: StoredRecord<VideoSceneProfile>, patch: Partial<VideoSceneProfile>) => Promise<void>;
  onAddScene: (projectKey: string, nextOrder: number) => Promise<void>;
  onSwapScenes: (a: StoredRecord<VideoSceneProfile>, b: StoredRecord<VideoSceneProfile>) => Promise<void>;
}

type InspTab = "scene" | "captions" | "audio" | "render";

export function StudioTab({
  project,
  scenes,
  renders,
  brandAccent,
  readOnly,
  saving,
  onSaveProject,
  onSaveScene,
  onAddScene,
  onSwapScenes,
}: StudioTabProps) {
  const { t } = useLocale();
  const [sceneIdx, setSceneIdx] = useState(0);
  const [inspTab, setInspTab] = useState<InspTab>("scene");
  const [safeZone, setSafeZone] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [playheadDs, setPlayheadDs] = useState(0);

  const activeScene = scenes[sceneIdx] ?? scenes[0] ?? null;

  const [title, setTitle] = useState(project.profile.title);
  const [source, setSource] = useState<SceneSource>(activeScene?.profile.source ?? "HyperFrames");
  const [prompt, setPrompt] = useState(activeScene?.profile.prompt ?? "");
  const [hook, setHook] = useState(activeScene?.profile.hook ?? "");
  const [caption, setCaption] = useState(activeScene?.profile.caption ?? "");
  const [durationDs, setDurationDs] = useState(activeScene?.profile.duration_ds ?? 40);
  const [motion, setMotion] = useState<SceneMotion>(activeScene?.profile.motion ?? "zoom");
  const [transition, setTransition] = useState<SceneTransition>(activeScene?.profile.transition ?? "Cut");

  const [captionStyle, setCaptionStyle] = useState<CaptionStyle>(project.profile.caption_style);
  const [captionPos, setCaptionPos] = useState<CaptionPos>(project.profile.caption_pos);
  const [voiceType, setVoiceType] = useState(project.profile.audio_json.voice_type);
  const [voiceScript, setVoiceScript] = useState(project.profile.audio_json.voice_script);
  const [bgmTrack, setBgmTrack] = useState(project.profile.audio_json.bgm_track);
  const [autoDuck, setAutoDuck] = useState(project.profile.audio_json.auto_duck);

  useEffect(() => {
    setTitle(project.profile.title);
    setCaptionStyle(project.profile.caption_style);
    setCaptionPos(project.profile.caption_pos);
    setVoiceType(project.profile.audio_json.voice_type);
    setVoiceScript(project.profile.audio_json.voice_script);
    setBgmTrack(project.profile.audio_json.bgm_track);
    setAutoDuck(project.profile.audio_json.auto_duck);
  }, [project.id, project.revision]);

  useEffect(() => {
    if (!activeScene) return;
    setSource(activeScene.profile.source);
    setPrompt(activeScene.profile.prompt);
    setHook(activeScene.profile.hook);
    setCaption(activeScene.profile.caption);
    setDurationDs(activeScene.profile.duration_ds);
    setMotion(activeScene.profile.motion);
    setTransition(activeScene.profile.transition);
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

  const liveScene = activeScene
    ? {
        ...activeScene.profile,
        source,
        prompt,
        hook,
        caption,
        duration_ds: durationDs,
        motion,
        transition,
      }
    : null;

  return (
    <div className="vs-studio">
      <div className="vs-proj-bar">
        <div className="vs-row">
          <input
            type="text"
            className="vs-title-input"
            value={title}
            disabled={readOnly}
            aria-label={t("projectTitleLabel")}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => {
              if (!readOnly && title.trim() && title !== project.profile.title) {
                void onSaveProject(project, { title: title.trim() });
              }
            }}
          />
          <span className="vs-chip num">
            {project.profile.aspect} · {project.profile.resolution}
          </span>
          <span className="vs-chip">{project.profile.engine}</span>
          <span className="vs-chip num">
            {fmtCostMicros(project.profile.est_cost_micros)} · {scenes.length}
          </span>
        </div>
      </div>

      <div className="vs-studio-grid">
        <SceneStage
          aspect={project.profile.aspect}
          scene={liveScene}
          sceneIndex={sceneIdx}
          totalScenes={scenes.length}
          totalDs={totalDs}
          playheadDs={playheadDs}
          playing={playing}
          safeZone={safeZone}
          captionStyle={captionStyle}
          captionPos={captionPos}
          brandSlug={project.profile.brand_slug}
          brandAccent={brandAccent}
          onAspectChange={
            readOnly
              ? undefined
              : (ar: VideoAspect) => {
                  void onSaveProject(project, {
                    aspect: ar,
                    resolution: resolutionForAspect(ar),
                    caption_pos: ar === "9:16" ? "safe" : "lower",
                  });
                }
          }
          onToggleSafeZone={() => setSafeZone((v) => !v)}
          onTogglePlay={() => setPlaying((p) => !p)}
          onPrevScene={() => setSceneIdx((i) => Math.max(0, i - 1))}
          onNextScene={() => setSceneIdx((i) => Math.min(scenes.length - 1, i + 1))}
        />

        <aside className="vs-inspector">
          <div className="vs-insp-tabs" role="tablist">
            {(
              [
                ["scene", t("inspScene")],
                ["captions", t("inspCaptions")],
                ["audio", t("inspAudio")],
                ["render", t("inspRender")],
              ] as [InspTab, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                className="vs-insp-tab"
                aria-selected={inspTab === id}
                onClick={() => setInspTab(id)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="vs-insp-body">
            {inspTab === "scene" && activeScene && (
              <form
                className="vs-stack"
                onSubmit={(e) => {
                  e.preventDefault();
                  void onSaveScene(activeScene, {
                    source,
                    prompt,
                    duration_ds: durationDs,
                    motion,
                    transition,
                  });
                }}
              >
                <div className="vs-field-block">
                  <span className="vs-field-lbl">{t("clipSource")}</span>
                  <div className="vs-seg vs-seg-full">
                    {(["Seedance 2.5", "HyperFrames", "Upload R2"] as SceneSource[]).map((src) => (
                      <button
                        key={src}
                        type="button"
                        className="vs-seg-btn"
                        aria-pressed={source === src}
                        disabled={readOnly}
                        onClick={() => setSource(src)}
                      >
                        {src.split(" ")[0]}
                      </button>
                    ))}
                  </div>
                </div>
                <Field label={t("scenePrompt")} disabled={readOnly}>
                  {(props) => (
                    <textarea
                      {...props}
                      className="field"
                      rows={3}
                      value={prompt}
                      onChange={(e) => setPrompt(e.target.value)}
                    />
                  )}
                </Field>
                <Field label={`${t("durationLabel")}: ${(durationDs / 10).toFixed(1)}s`} disabled={readOnly}>
                  {(props) => (
                    <input
                      {...props}
                      type="range"
                      min={15}
                      max={100}
                      step={5}
                      value={durationDs}
                      onChange={(e) => setDurationDs(Number(e.target.value))}
                    />
                  )}
                </Field>
                <div className="vs-two-col">
                  <Field label={t("motionLabel")} disabled={readOnly}>
                    {(props) => (
                      <Select
                        id={props.id}
                        value={motion}
                        disabled={readOnly}
                        onChange={(v) => setMotion(v as SceneMotion)}
                        options={[
                          { value: "zoom", label: "Zoom" },
                          { value: "pan", label: "Pan" },
                          { value: "static", label: "Static" },
                        ]}
                      />
                    )}
                  </Field>
                  <Field label={t("transitionLabel")} disabled={readOnly}>
                    {(props) => (
                      <Select
                        id={props.id}
                        value={transition}
                        disabled={readOnly}
                        onChange={(v) => setTransition(v as SceneTransition)}
                        options={[
                          { value: "Cut", label: "Cut" },
                          { value: "Crossfade 0.3s", label: "Crossfade 0.3s" },
                          { value: "Slide up", label: "Slide up" },
                        ]}
                      />
                    )}
                  </Field>
                </div>
                {!readOnly && (
                  <Button type="submit" size="sm" variant="primary" disabled={saving}>
                    {saving ? t("saving") : t("saveScene")}
                  </Button>
                )}
              </form>
            )}

            {inspTab === "captions" && activeScene && (
              <form
                className="vs-stack"
                onSubmit={(e) => {
                  e.preventDefault();
                  void Promise.all([
                    onSaveScene(activeScene, { hook, caption }),
                    onSaveProject(project, { caption_style: captionStyle, caption_pos: captionPos }),
                  ]);
                }}
              >
                <Field label={t("hookHeading")} disabled={readOnly}>
                  {(props) => (
                    <input
                      {...props}
                      type="text"
                      className="field"
                      maxLength={40}
                      value={hook}
                      onChange={(e) => setHook(e.target.value)}
                    />
                  )}
                </Field>
                <Field label={`${t("timedCaption")} (${caption.length}/90)`} disabled={readOnly}>
                  {(props) => (
                    <textarea
                      {...props}
                      className="field"
                      rows={3}
                      maxLength={90}
                      value={caption}
                      onChange={(e) => setCaption(e.target.value)}
                    />
                  )}
                </Field>
                <div className="vs-field-block">
                  <span className="vs-field-lbl">{t("captionStyle")}</span>
                  <div className="vs-seg vs-seg-full">
                    {(["kinetic", "clean", "minimal", "off"] as CaptionStyle[]).map((st) => (
                      <button
                        key={st}
                        type="button"
                        className="vs-seg-btn"
                        aria-pressed={captionStyle === st}
                        disabled={readOnly}
                        onClick={() => setCaptionStyle(st)}
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                </div>
                <Field label={t("captionPos")} disabled={readOnly}>
                  {(props) => (
                    <Select
                      id={props.id}
                      value={captionPos}
                      disabled={readOnly}
                      onChange={(v) => setCaptionPos(v as CaptionPos)}
                      options={[
                        { value: "safe", label: "IG Reels safe" },
                        { value: "lower", label: "Lower third" },
                        { value: "center", label: "Center" },
                      ]}
                    />
                  )}
                </Field>
                {!readOnly && (
                  <Button type="submit" size="sm" variant="primary" disabled={saving}>
                    {saving ? t("saving") : t("saveScene")}
                  </Button>
                )}
              </form>
            )}

            {inspTab === "audio" && (
              <form
                className="vs-stack"
                onSubmit={(e) => {
                  e.preventDefault();
                  void onSaveProject(project, {
                    audio_json: {
                      ...project.profile.audio_json,
                      voice_type: voiceType,
                      voice_script: voiceScript,
                      bgm_track: bgmTrack,
                      auto_duck: autoDuck,
                    },
                  });
                }}
              >
                <Field label={t("voiceType")} disabled={readOnly}>
                  {(props) => (
                    <Select
                      id={props.id}
                      value={voiceType}
                      disabled={readOnly}
                      onChange={setVoiceType}
                      options={[
                        { value: "Cantonese Warm (zh-HK)", label: "Cantonese Warm (zh-HK)" },
                        { value: "English Crisp (en)", label: "English Crisp (en)" },
                        { value: "None (Music only)", label: "None (Music only)" },
                      ]}
                    />
                  )}
                </Field>
                <Field label={t("voiceScript")} disabled={readOnly}>
                  {(props) => (
                    <textarea
                      {...props}
                      className="field"
                      rows={3}
                      value={voiceScript}
                      onChange={(e) => setVoiceScript(e.target.value)}
                    />
                  )}
                </Field>
                <Field label={t("bgmTrack")} disabled={readOnly}>
                  {(props) => (
                    <Select
                      id={props.id}
                      value={bgmTrack}
                      disabled={readOnly}
                      onChange={setBgmTrack}
                      options={[
                        { value: "Lo-Fi Espresso Groove (92 BPM)", label: "Lo-Fi Espresso Groove (92 BPM)" },
                        { value: "Morning Acoustic Breeze", label: "Morning Acoustic Breeze" },
                        { value: "Minimal Ambient Pulse", label: "Minimal Ambient Pulse" },
                      ]}
                    />
                  )}
                </Field>
                <label className="vs-check-row">
                  <input
                    type="checkbox"
                    checked={autoDuck}
                    disabled={readOnly}
                    onChange={(e) => setAutoDuck(e.target.checked)}
                  />
                  <span>{t("autoDuck")}</span>
                </label>
                {!readOnly && (
                  <Button type="submit" size="sm" variant="primary" disabled={saving}>
                    {saving ? t("saving") : t("saveProjectAudio")}
                  </Button>
                )}
              </form>
            )}

            {inspTab === "render" && (
              <div className="vs-stack">
                <div className="vs-info-box">
                  <div className="vs-info-title">{t("renderHistory")}</div>
                  {renders.length === 0 ? (
                    <Notice>{t("noRenders")}</Notice>
                  ) : (
                    renders.map((r) => (
                      <div key={r.id} className="vs-render-row">
                        <div className="num">{r.profile.preset}</div>
                        <div className="vs-muted num">{r.profile.wiki_path}</div>
                        <div className="vs-muted num">
                          sha256:{r.profile.sha256.slice(0, 12)}… ·{" "}
                          {(r.profile.size_bytes / 1048576).toFixed(1)} MiB
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>

      <section className="vs-timeline">
        <div className="vs-timeline-head">
          <span className="vs-chip num">
            {scenes.length} · {fmtDeciseconds(totalDs)}
          </span>
          {!readOnly && (
            <div className="vs-row">
              <Button
                size="sm"
                variant="secondary"
                disabled={saving || sceneIdx === 0}
                onClick={() => {
                  const a = scenes[sceneIdx];
                  const b = scenes[sceneIdx - 1];
                  if (a && b) {
                    setSceneIdx(sceneIdx - 1);
                    void onSwapScenes(a, b);
                  }
                }}
              >
                {t("moveLeft")}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={saving || sceneIdx >= scenes.length - 1}
                onClick={() => {
                  const a = scenes[sceneIdx];
                  const b = scenes[sceneIdx + 1];
                  if (a && b) {
                    setSceneIdx(sceneIdx + 1);
                    void onSwapScenes(a, b);
                  }
                }}
              >
                {t("moveRight")}
              </Button>
              <Button
                size="sm"
                variant="primary"
                disabled={saving}
                onClick={() => void onAddScene(project.profile.project_key, scenes.length + 1)}
              >
                {t("addScene")}
              </Button>
            </div>
          )}
        </div>
        <div className="vs-track-lane">
          {scenes.map((s, idx) => (
            <button
              key={s.id}
              type="button"
              className={`vs-scene-block ${idx === sceneIdx ? "is-selected" : ""}`}
              style={{ flex: `${Math.max(15, s.profile.duration_ds)} 0 0` }}
              onClick={() => setSceneIdx(idx)}
            >
              <div className="vs-block-title">{s.profile.title}</div>
              <div className="vs-block-meta num">
                <span>{s.profile.source}</span>
                <span>{(s.profile.duration_ds / 10).toFixed(1)}s</span>
              </div>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
