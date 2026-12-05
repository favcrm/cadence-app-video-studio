import { Button, Field, Select } from "@cadence/screen-ui";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  fmtCostMicros,
  fmtDeciseconds,
  resolutionForAspect,
  sceneSourceLabel,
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
import { usePlaybackClock } from "./playback";
import { SceneStage } from "./SceneStage";
import { clampSceneDuration, SceneTimeline } from "./SceneTimeline";
import { ClipPicker } from "./ClipPicker";
import { ExportPanel } from "./ExportPanel";
import { MAX_SCENE_ORDER_ITEMS } from "./records";

interface StudioTabProps {
  project: StoredRecord<VideoProjectProfile>;
  allProjects: StoredRecord<VideoProjectProfile>[];
  scenes: StoredRecord<VideoSceneProfile>[];
  clipLibrary: StoredRecord<VideoSceneProfile>[];
  renders: StoredRecord<VideoRenderProfile>[];
  brandAccent: string;
  readOnly: boolean;
  saving: boolean;
  onSelectProject: (projectKey: string) => void;
  onOpenBrand: () => void;
  onRefresh: () => void;
  onNewVideo?: () => void;
  onSaveProject: (project: StoredRecord<VideoProjectProfile>, patch: Partial<VideoProjectProfile>) => Promise<void>;
  onSaveScene: (scene: StoredRecord<VideoSceneProfile>, patch: Partial<VideoSceneProfile>) => Promise<void>;
  onAddScene: (projectKey: string, nextOrder: number) => Promise<void>;
  onDuplicateScene: (scene: StoredRecord<VideoSceneProfile>, nextOrder: number) => Promise<void>;
  onArchiveScene: (scene: StoredRecord<VideoSceneProfile>) => Promise<void>;
  canReorder: boolean;
  onMoveScene: (scene: StoredRecord<VideoSceneProfile>, index: number) => Promise<boolean>;
}

type InspTab = "scene" | "captions" | "audio" | "render";

export function StudioTab({
  project,
  allProjects,
  scenes,
  clipLibrary,
  renders,
  brandAccent,
  readOnly,
  saving,
  onSelectProject,
  onOpenBrand,
  onRefresh,
  onNewVideo,
  onSaveProject,
  onSaveScene,
  onAddScene,
  onDuplicateScene,
  onArchiveScene,
  canReorder: canWriteOrder,
  onMoveScene,
}: StudioTabProps) {
  const { locale, t } = useLocale();
  const clock = usePlaybackClock(scenes, { keyboardShortcuts: true });
  const [inspTab, setInspTab] = useState<InspTab>("scene");
  const [safeZone, setSafeZone] = useState(true);

  const activeScene = scenes[clock.sceneIdx] ?? scenes[0] ?? null;
  const pendingSelection = useRef<{ id: string; scenes: typeof scenes } | null>(null);
  const [timelineAnnouncement, setTimelineAnnouncement] = useState("");

  const [title, setTitle] = useState(project.profile.title);
  const [source, setSource] = useState<SceneSource>(activeScene?.profile.source ?? "HyperFrames");
  const [videoModel, setVideoModel] = useState(activeScene?.profile.video_model ?? "");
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
  useEffect(() => { clock.selectScene(0); }, [project.id]);

  useLayoutEffect(() => {
    const pending = pendingSelection.current;
    if (!pending || pending.scenes === scenes) return;
    const index = scenes.findIndex((scene) => scene.id === pending.id);
    if (index >= 0 && index !== clock.sceneIdx) clock.selectScene(index);
    else pendingSelection.current = null;
  }, [scenes, clock.sceneIdx, clock.selectScene]);
  useEffect(() => {
    if (!activeScene) return;
    if (pendingSelection.current && pendingSelection.current.id !== activeScene.id) return;
    pendingSelection.current = null;
    setSource(activeScene.profile.source);
    setVideoModel(activeScene.profile.video_model ?? "");
    setPrompt(activeScene.profile.prompt);
    setHook(activeScene.profile.hook);
    setCaption(activeScene.profile.caption);
    setDurationDs(activeScene.profile.duration_ds);
    setMotion(activeScene.profile.motion);
    setTransition(activeScene.profile.transition);
  }, [activeScene?.id, activeScene?.revision]);

  const liveScene = activeScene
    ? {
        ...activeScene.profile,
        source,
        video_model: videoModel.trim() || null,
        prompt,
        hook,
        caption,
        duration_ds: durationDs,
        motion,
        transition,
      }
    : null;

  const activeProjects = allProjects.filter((p) => p.profile.archived !== true);
  const playheadPct = clock.totalMs > 0 ? Math.min(100, (clock.playheadMs / clock.totalMs) * 100) : 0;
  const sceneDirty = !!activeScene && (
    source !== activeScene.profile.source || videoModel !== (activeScene.profile.video_model ?? "") ||
    prompt !== activeScene.profile.prompt || hook !== activeScene.profile.hook ||
    caption !== activeScene.profile.caption || durationDs !== activeScene.profile.duration_ds ||
    motion !== activeScene.profile.motion || transition !== activeScene.profile.transition
  );
  const projectDirty = title !== project.profile.title ||
    captionStyle !== project.profile.caption_style || captionPos !== project.profile.caption_pos ||
    voiceType !== project.profile.audio_json.voice_type || voiceScript !== project.profile.audio_json.voice_script ||
    bgmTrack !== project.profile.audio_json.bgm_track || autoDuck !== project.profile.audio_json.auto_duck;
  const timelineDisabled = saving || sceneDirty || projectDirty;
  const atSceneLimit = scenes.length >= MAX_SCENE_ORDER_ITEMS;
  const canReorder = canWriteOrder && scenes.length <= MAX_SCENE_ORDER_ITEMS;
  const moveScene = async (scene: StoredRecord<VideoSceneProfile>, index: number) => {
    if (!activeScene || timelineDisabled || !canReorder) return;
    pendingSelection.current = { id: activeScene.id, scenes };
    if (!await onMoveScene(scene, index)) pendingSelection.current = null;
    else setTimelineAnnouncement(t("sceneMoved", { title: scene.profile.title, position: index + 1, count: scenes.length }));
  };
  const trimScene = (scene: StoredRecord<VideoSceneProfile>, duration: number) => {
    if (!timelineDisabled && duration !== scene.profile.duration_ds) {
      void onSaveScene(scene, { duration_ds: duration });
    }
  };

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
          <span className="vs-chip num">
            {fmtCostMicros(project.profile.est_cost_micros)} · {scenes.length}
          </span>
        </div>

        <div className="vs-row">
          {activeProjects.length > 1 && (
            <div className="vs-proj-switch">
              <Select
                id="vs-project-switcher"
                value={project.profile.project_key}
                onChange={onSelectProject}
                options={activeProjects.map((p) => ({
                  value: p.profile.project_key,
                  label: p.profile.title,
                }))}
              />
            </div>
          )}
          <button type="button" className="vs-brand-pill" onClick={onOpenBrand}>
            <span className="vs-dot" style={{ background: brandAccent }} />
            <span>{t("brandChip", { slug: project.profile.brand_slug })}</span>
          </button>
          <Button size="sm" variant="secondary" onClick={onRefresh}>
            {t("refresh")}
          </Button>
          {!readOnly && onNewVideo && (
            <Button size="sm" variant="primary" onClick={onNewVideo}>
              + {t("newVideo")}
            </Button>
          )}
        </div>
      </div>

      <div className="vs-studio-grid">
        <SceneStage
          aspect={project.profile.aspect}
          scene={liveScene}
          sceneIndex={clock.sceneIdx}
          totalScenes={scenes.length}
          totalDs={clock.totalDs}
          playheadDs={clock.playheadDs}
          playheadMs={clock.playheadMs}
          totalMs={clock.totalMs}
          sceneElapsedMs={clock.sceneElapsedMs}
          sceneProgress={clock.sceneProgress}
          playing={clock.playing}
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
          onTogglePlay={clock.togglePlay}
          onSeekMs={clock.seekMs}
          onPrevScene={() => clock.selectScene(clock.sceneIdx - 1)}
          onNextScene={() => clock.selectScene(clock.sceneIdx + 1)}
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
                    video_model: source === "Seedance 2.5" ? videoModel.trim() || null : null,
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
                        {sceneSourceLabel(src, locale)}
                      </button>
                    ))}
                  </div>
                </div>
                {source === "Seedance 2.5" && (
                  <Field label={t("videoModelLabel")} disabled={readOnly}>
                    {(props) => (
                      <input
                        {...props}
                        type="text"
                        className="field"
                        maxLength={80}
                        value={videoModel}
                        placeholder={t("videoModelPlaceholder")}
                        onChange={(e) => setVideoModel(e.target.value)}
                      />
                    )}
                  </Field>
                )}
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
                <div className="vs-clip-status">
                  <span className="vs-field-lbl">{t("attachedMediaRef")}</span>
                  <div className="vs-muted num">
                    {activeScene.profile.media_ref || activeScene.profile.asset_wiki_path
                      ? (activeScene.profile.media_ref ?? activeScene.profile.asset_wiki_path)
                      : t("noMediaAttached")}
                  </div>
                </div>
                {!readOnly && <ClipPicker key={`${activeScene.id}:${activeScene.revision}`} scene={activeScene} library={clipLibrary} disabled={timelineDisabled} onSave={onSaveScene} />}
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
                        { value: "center", label: "Center hook" },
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
                        { value: "Mandarin Studio (zh)", label: "Mandarin Studio (zh)" },
                        { value: "No voiceover", label: "No voiceover" },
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
                        { value: "Minimal Ambient Pulse", label: "Minimal Ambient Pulse" },
                        { value: "Upbeat Retail Pop (118 BPM)", label: "Upbeat Retail Pop (118 BPM)" },
                        { value: "None", label: "None" },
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

            <div hidden={inspTab !== "render"}>
              <ExportPanel project={project} scenes={scenes} renders={renders} disabled={timelineDisabled} readOnly={readOnly} active={inspTab === "render"} onSaved={onRefresh} />
            </div>
          </div>
        </aside>
      </div>

      <section className="vs-timeline" onKeyDown={(event) => {
        if ((event.target as HTMLElement).tagName === "BUTTON") event.stopPropagation();
      }}>
        <div className="vs-timeline-head">
          <span className="vs-chip num">
            {fmtDeciseconds(clock.playheadDs)} / {fmtDeciseconds(clock.totalDs)} · {scenes.length}
          </span>
          {!readOnly && (
            <div className="vs-row">
              <Button
                size="sm"
                variant="secondary"
                disabled={timelineDisabled || !canReorder || clock.sceneIdx === 0}
                onClick={() => { if (activeScene) void moveScene(activeScene, clock.sceneIdx - 1); }}
              >
                {t("moveLeft")}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={timelineDisabled || !canReorder || clock.sceneIdx >= scenes.length - 1}
                onClick={() => { if (activeScene) void moveScene(activeScene, clock.sceneIdx + 1); }}
              >
                {t("moveRight")}
              </Button>
              {activeScene && <>
                <Button size="sm" variant="secondary" disabled={timelineDisabled || activeScene.profile.duration_ds <= 15} onClick={() => trimScene(activeScene, clampSceneDuration(activeScene.profile.duration_ds - 5))}>{t("trimShorter")}</Button>
                <Button size="sm" variant="secondary" disabled={timelineDisabled || activeScene.profile.duration_ds >= 100} onClick={() => trimScene(activeScene, clampSceneDuration(activeScene.profile.duration_ds + 5))}>{t("trimLonger")}</Button>
              </>}
              {activeScene && (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={timelineDisabled || atSceneLimit}
                  onClick={() => void onDuplicateScene(activeScene, scenes.length + 1)}
                >
                  {t("duplicateScene")}
                </Button>
              )}
              {activeScene && scenes.length > 1 && (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={saving}
                  onClick={() => {
                    clock.selectScene(Math.max(0, clock.sceneIdx - 1));
                    void onArchiveScene(activeScene);
                  }}
                >
                  {t("deleteScene")}
                </Button>
              )}
              <Button
                size="sm"
                variant="primary"
                disabled={timelineDisabled || atSceneLimit}
                onClick={() => void onAddScene(project.profile.project_key, scenes.length + 1)}
              >
                {t("addScene")}
              </Button>
            </div>
          )}
        </div>
        {sceneDirty || projectDirty ? <div className="vs-timeline-hint">{t("timelineSaveFirst")}</div> : null}
        {!readOnly && atSceneLimit && <div className="vs-timeline-hint">{t("timelineSceneLimit", { count: MAX_SCENE_ORDER_ITEMS })}</div>}
        <span className="vs-timeline-status" role="status">{timelineAnnouncement}</span>
        <div className="vs-track-wrap">
          <div className="vs-playhead-needle" style={{ left: `${playheadPct.toFixed(2)}%` }} aria-hidden="true" />
          <SceneTimeline scenes={scenes} selectedIndex={clock.sceneIdx} readOnly={readOnly} disabled={timelineDisabled} canReorder={canReorder} onSelect={clock.selectScene} onMove={(scene, index) => void moveScene(scene, index)} onTrim={trimScene} />
        </div>
      </section>
    </div>
  );
}
