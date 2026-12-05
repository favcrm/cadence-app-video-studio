import { Button } from "@cadence/screen-ui";
import { useEffect, useRef, type CSSProperties } from "react";
import {
  fmtDeciseconds,
  isMediaArtifactRef,
  isPlayableVideoRef,
  sceneModelLabel,
  type CaptionPos,
  type CaptionStyle,
  type VideoAspect,
  type VideoSceneProfile,
} from "../../domain/video";
import { useLocale } from "./locale";
import { useMediaArtifactUrl } from "./mediaArtifact";

interface SceneStageProps {
  aspect: VideoAspect;
  scene: VideoSceneProfile | null;
  sceneIndex: number;
  totalScenes: number;
  totalDs: number;
  playheadDs: number;
  playheadMs?: number;
  totalMs?: number;
  sceneElapsedMs?: number;
  sceneProgress?: number;
  playing: boolean;
  safeZone: boolean;
  captionStyle: CaptionStyle;
  captionPos: CaptionPos;
  brandSlug: string;
  brandAccent: string;
  compact?: boolean;
  onAspectChange?: (ar: VideoAspect) => void;
  onToggleSafeZone?: () => void;
  onTogglePlay: () => void;
  onSeekMs?: (ms: number) => void;
  onPrevScene: () => void;
  onNextScene: () => void;
}

function artworkTransform(scene: VideoSceneProfile, progress: number): string {
  const p = Math.max(0, Math.min(1, progress));
  if (scene.motion === "zoom") {
    return `scale(${(1 + 0.12 * p).toFixed(4)})`;
  }
  if (scene.motion === "pan") {
    const tx = (-4 + 8 * p).toFixed(3);
    return `translate3d(${tx}%, 0, 0) scale(1.09)`;
  }
  return `scale(${(1 + 0.02 * p).toFixed(4)})`;
}

function transitionStyle(scene: VideoSceneProfile, elapsedMs: number): CSSProperties {
  if (scene.transition === "Cut" || elapsedMs >= 300) {
    return { opacity: 1, transform: "none" };
  }
  const t = Math.max(0, Math.min(1, elapsedMs / 300));
  if (scene.transition === "Crossfade 0.3s") {
    return { opacity: 0.25 + 0.75 * t };
  }
  const dy = ((1 - t) * 18).toFixed(2);
  return { opacity: 0.3 + 0.7 * t, transform: `translate3d(0, ${dy}px, 0)` };
}

export function SceneArtwork({
  scene,
  brandSlug,
  accent,
  compact,
  progress = 0,
  elapsedMs = 300,
  playing = false,
}: {
  scene: VideoSceneProfile;
  brandSlug: string;
  accent: string;
  compact?: boolean;
  progress?: number;
  elapsedMs?: number;
  playing?: boolean;
}) {
  const { locale } = useLocale();
  const videoRef = useRef<HTMLVideoElement>(null);
  const directVideoSrc = isPlayableVideoRef(scene.asset_wiki_path)
    ? scene.asset_wiki_path!
    : isPlayableVideoRef(scene.media_ref)
      ? scene.media_ref!
      : null;
  const artifactBlobUrl = useMediaArtifactUrl(
    directVideoSrc === null && isMediaArtifactRef(scene.media_ref) ? scene.media_ref : null,
  );
  const videoSrc = directVideoSrc ?? artifactBlobUrl;

  useEffect(() => {
    const el = videoRef.current;
    if (!el || !videoSrc) return;
    if (playing) {
      if (Math.abs(el.currentTime - elapsedMs / 1000) > 0.35) {
        el.currentTime = elapsedMs / 1000;
      }
      void el.play().catch(() => undefined);
    } else {
      el.pause();
      if (Number.isFinite(el.duration) && el.duration > 0) {
        el.currentTime = Math.min(el.duration, elapsedMs / 1000);
      }
    }
  }, [playing, videoSrc, elapsedMs]);

  const motionStyle: CSSProperties = {
    transform: artworkTransform(scene, progress),
    willChange: "transform",
  };
  const enterStyle = transitionStyle(scene, elapsedMs);

  if (videoSrc) {
    return (
      <div className="vs-art vs-art-media" style={enterStyle}>
        <video
          ref={videoRef}
          src={videoSrc}
          className="vs-stage-video"
          style={motionStyle}
          muted
          playsInline
          loop
        />
      </div>
    );
  }

  if (scene.art_kind === "pour") {
    const liquidLevel = Math.round(92 - 14 * progress);
    return (
      <div
        className="vs-art"
        style={{
          ...enterStyle,
          background: `radial-gradient(circle at ${(30 + 25 * progress).toFixed(1)}% 25%, ${accent}4a, #140f0a 65%, #090b0f 100%)`,
        }}
      >
        <div className="vs-art-layer" style={motionStyle}>
          <svg viewBox="0 0 180 220" width={compact ? 84 : 136} aria-hidden="true">
            <rect
              x="44"
              y="54"
              width="92"
              height="128"
              rx="14"
              fill="rgba(255,255,255,0.08)"
              stroke="rgba(255,255,255,0.3)"
              strokeWidth="2"
            />
            <rect
              x="49"
              y={liquidLevel}
              width="82"
              height={176 - liquidLevel}
              rx="10"
              fill={accent}
              fillOpacity="0.76"
            />
            <path d="M90 10 C90 38 86 64 88 98" stroke={accent} strokeWidth="6" strokeLinecap="round" />
          </svg>
        </div>
      </div>
    );
  }
  if (scene.art_kind === "card") {
    return (
      <div
        className="vs-art"
        style={{
          ...enterStyle,
          background: `linear-gradient(${(155 + 18 * progress).toFixed(0)}deg, #161a22 0%, #1f2733 55%, ${accent}38 100%)`,
        }}
      >
        <div className="vs-art-card" style={{ ...motionStyle, borderColor: "rgba(255,255,255,0.16)" }}>
          <div className="vs-art-kicker" style={{ color: accent }}>
            {sceneModelLabel(scene, locale)}
          </div>
          <div className="vs-art-hook">{scene.hook || "FEATURE"}</div>
        </div>
      </div>
    );
  }
  if (scene.art_kind === "outro") {
    return (
      <div
        className="vs-art"
        style={{ ...enterStyle, background: "linear-gradient(180deg, #111419 0%, #1d222b 100%)" }}
      >
        <div className="vs-art-outro" style={motionStyle}>
          <div className="vs-art-mark" style={{ background: accent }}>
            {brandSlug.slice(0, 1).toUpperCase()}
          </div>
          <div className="vs-art-hook">{scene.hook || brandSlug}</div>
        </div>
      </div>
    );
  }
  return (
    <div
      className="vs-art"
      style={{
        ...enterStyle,
        background: `radial-gradient(circle at ${(60 - 20 * progress).toFixed(1)}% 20%, ${accent}52, #17151a 58%, #0c0e12 100%)`,
      }}
    >
      <div className="vs-art-kinetic" style={motionStyle}>
        <div className="vs-art-kicker" style={{ color: accent }}>
          {sceneModelLabel(scene, locale)}
        </div>
        <div className="vs-art-hook">{scene.hook || "VIDEO SCENE"}</div>
      </div>
    </div>
  );
}

export function SceneStage({
  aspect,
  scene,
  sceneIndex,
  totalScenes,
  totalDs,
  playheadDs,
  playheadMs = playheadDs * 100,
  totalMs = Math.max(100, totalDs * 100),
  sceneElapsedMs = 300,
  sceneProgress = 0,
  playing,
  safeZone,
  captionStyle,
  captionPos,
  brandSlug,
  brandAccent,
  compact,
  onAspectChange,
  onToggleSafeZone,
  onTogglePlay,
  onSeekMs,
  onPrevScene,
  onNextScene,
}: SceneStageProps) {
  const { locale, t } = useLocale();
  const arClass = aspect === "16:9" ? "ar-16-9" : aspect === "1:1" ? "ar-1-1" : "ar-9-16";
  const hasGeneratedClip = Boolean(scene?.media_ref || scene?.asset_wiki_path);

  return (
    <section className="vs-stage-card">
      <div className="vs-stage-toolbar">
        <div className="vs-row">
          {onAspectChange ? (
            <div className="vs-seg" role="group" aria-label={t("aspectLabel")}>
              {(["9:16", "16:9", "1:1"] as VideoAspect[]).map((ar) => (
                <button
                  key={ar}
                  type="button"
                  className="vs-seg-btn"
                  aria-pressed={aspect === ar}
                  onClick={() => onAspectChange(ar)}
                >
                  {ar}
                </button>
              ))}
            </div>
          ) : (
            <span className="vs-chip num">{aspect}</span>
          )}
          {onToggleSafeZone && aspect === "9:16" && (
            <Button
              size="sm"
              variant={safeZone ? "primary" : "secondary"}
              onClick={onToggleSafeZone}
            >
              {t("safeZone")}
            </Button>
          )}
        </div>
        <div className="vs-row">
          {scene && (
            <span className="vs-chip num">
              {scene.title} · {sceneModelLabel(scene, locale)}
            </span>
          )}
          <span className="vs-chip">
            {hasGeneratedClip ? t("clipAttached") : t("storyboardPreview")}
          </span>
        </div>
      </div>

      <div className={`vs-stage-viewport ${compact ? "is-compact" : ""}`}>
        <div className={`vs-video-frame ${arClass}`}>
          {scene ? (
            <div className={`vs-scene-canvas ${playing ? "is-playing" : ""}`}>
              <SceneArtwork
                scene={scene}
                brandSlug={brandSlug}
                accent={brandAccent}
                compact={compact}
                progress={sceneProgress}
                elapsedMs={sceneElapsedMs}
                playing={playing}
              />
              <div className="vs-watermark">
                <span className="vs-dot" style={{ background: brandAccent }} />
                <span>{brandSlug}</span>
              </div>
              <div className="vs-scene-index num">
                {sceneIndex + 1}/{totalScenes}
              </div>
              {captionStyle !== "off" && scene.caption && (
                <div
                  className={`vs-cap-overlay pos-${captionPos} style-${captionStyle}`}
                  style={
                    captionStyle === "kinetic" && playing
                      ? { opacity: Math.min(1, 0.45 + sceneElapsedMs / 280) }
                      : undefined
                  }
                >
                  <div className="vs-cap-pill" style={{ borderLeftColor: brandAccent }}>
                    {scene.caption}
                  </div>
                </div>
              )}
              {safeZone && aspect === "9:16" && (
                <div className="vs-safe-guide" aria-hidden="true">
                  <div className="vs-safe-right" />
                  <div className="vs-safe-bottom" />
                </div>
              )}
            </div>
          ) : (
            <div className="vs-empty-stage">{t("noScenesYet")}</div>
          )}
        </div>
      </div>

      <div className="vs-transport">
        <div className="vs-row vs-transport-controls">
          <Button size="sm" variant="secondary" onClick={onPrevScene} aria-label={t("prevScene")}>
            ‹
          </Button>
          <Button size="sm" variant="primary" onClick={onTogglePlay}>
            {playing ? t("pause") : t("play")}
          </Button>
          <Button size="sm" variant="secondary" onClick={onNextScene} aria-label={t("nextScene")}>
            ›
          </Button>
          <span className="vs-timecode num">
            {fmtDeciseconds(playheadDs)} <span>/ {fmtDeciseconds(totalDs)}</span>
          </span>
        </div>
        {onSeekMs && totalMs > 0 && (
          <input
            type="range"
            className="vs-scrubber"
            min={0}
            max={totalMs}
            step={50}
            value={Math.min(totalMs, playheadMs)}
            aria-label={t("timelineSeekAria")}
            onChange={(e) => onSeekMs(Number(e.target.value))}
          />
        )}
      </div>
    </section>
  );
}
