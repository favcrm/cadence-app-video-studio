import { Button } from "@cadence/screen-ui";
import { fmtDeciseconds, type CaptionPos, type CaptionStyle, type VideoAspect, type VideoSceneProfile } from "../../domain/video";
import { useLocale } from "./locale";

interface SceneStageProps {
  aspect: VideoAspect;
  scene: VideoSceneProfile | null;
  sceneIndex: number;
  totalScenes: number;
  totalDs: number;
  playheadDs: number;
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
  onPrevScene: () => void;
  onNextScene: () => void;
}

export function SceneArtwork({
  scene,
  brandSlug,
  accent,
  compact,
}: {
  scene: VideoSceneProfile;
  brandSlug: string;
  accent: string;
  compact?: boolean;
}) {
  if (scene.art_kind === "pour") {
    return (
      <div className="vs-art" style={{ background: `radial-gradient(circle at 30% 25%, ${accent}44, #140f0a 65%, #090b0f 100%)` }}>
        <svg viewBox="0 0 180 220" width={compact ? 84 : 136} aria-hidden="true">
          <rect x="44" y="54" width="92" height="128" rx="14" fill="rgba(255,255,255,0.08)" stroke="rgba(255,255,255,0.3)" strokeWidth="2" />
          <rect x="49" y="92" width="82" height="84" rx="10" fill={accent} fillOpacity="0.72" />
          <path d="M90 10 C90 38 86 64 88 98" stroke={accent} strokeWidth="6" strokeLinecap="round" />
        </svg>
      </div>
    );
  }
  if (scene.art_kind === "card") {
    return (
      <div className="vs-art" style={{ background: `linear-gradient(155deg, #161a22 0%, #1f2733 55%, ${accent}33 100%)` }}>
        <div className="vs-art-card" style={{ borderColor: "rgba(255,255,255,0.16)" }}>
          <div className="vs-art-kicker" style={{ color: accent }}>HYPERFRAMES CARD</div>
          <div className="vs-art-hook">{scene.hook || "FEATURE"}</div>
        </div>
      </div>
    );
  }
  if (scene.art_kind === "outro") {
    return (
      <div className="vs-art" style={{ background: "linear-gradient(180deg, #111419 0%, #1d222b 100%)" }}>
        <div className="vs-art-outro">
          <div className="vs-art-mark" style={{ background: accent }}>{brandSlug.slice(0, 1).toUpperCase()}</div>
          <div className="vs-art-hook">{scene.hook || brandSlug}</div>
        </div>
      </div>
    );
  }
  return (
    <div className="vs-art" style={{ background: `radial-gradient(circle at 60% 20%, ${accent}4a, #17151a 58%, #0c0e12 100%)` }}>
      <div className="vs-art-kinetic">
        <div className="vs-art-kicker" style={{ color: accent }}>HYPERFRAMES MOTION</div>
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
  onPrevScene,
  onNextScene,
}: SceneStageProps) {
  const { t } = useLocale();
  const arClass = aspect === "16:9" ? "ar-16-9" : aspect === "1:1" ? "ar-1-1" : "ar-9-16";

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
          {scene && <span className="vs-chip num">{scene.title} · {scene.source}</span>}
        </div>
      </div>

      <div className={`vs-stage-viewport ${compact ? "is-compact" : ""}`}>
        <div className={`vs-video-frame ${arClass}`}>
          {scene ? (
            <div className={`vs-scene-canvas ${playing ? "is-playing" : ""}`}>
              <SceneArtwork scene={scene} brandSlug={brandSlug} accent={brandAccent} compact={compact} />
              <div className="vs-watermark">
                <span className="vs-dot" style={{ background: brandAccent }} />
                <span>{brandSlug}</span>
              </div>
              <div className="vs-scene-index num">
                {sceneIndex + 1}/{totalScenes}
              </div>
              {captionStyle !== "off" && scene.caption && (
                <div className={`vs-cap-overlay pos-${captionPos} style-${captionStyle}`}>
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
            <div className="vs-empty-stage">No scene selected</div>
          )}
        </div>
      </div>

      <div className="vs-transport">
        <div className="vs-row">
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
      </div>
    </section>
  );
}
