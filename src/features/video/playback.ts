import { useCallback, useEffect, useRef, useState } from "react";
import type { StoredRecord, VideoSceneProfile } from "../../domain/video";

export interface TimelineMetrics {
  totalMs: number;
  sceneIdx: number;
  sceneStartMs: number;
  sceneDurationMs: number;
  sceneElapsedMs: number;
  sceneProgress: number;
}

export function advancePlayhead(
  currentMs: number,
  dtMs: number,
  totalMs: number,
): { nextMs: number; finished: boolean } {
  if (totalMs <= 0) return { nextMs: 0, finished: true };
  const dt = Math.min(250, Math.max(0, dtMs));
  const next = Math.max(0, currentMs) + dt;
  if (next >= totalMs) {
    return { nextMs: 0, finished: true };
  }
  return { nextMs: next, finished: false };
}

export function sceneStartMsAt(
  scenes: readonly { profile: Pick<VideoSceneProfile, "duration_ds"> }[],
  index: number,
): number {
  let acc = 0;
  const clamped = Math.max(0, Math.min(index, scenes.length));
  for (let i = 0; i < clamped; i++) {
    acc += Math.max(100, scenes[i].profile.duration_ds * 100);
  }
  return acc;
}

export function computeTimelineState(
  scenes: readonly { profile: Pick<VideoSceneProfile, "duration_ds"> }[],
  playheadMs: number,
): TimelineMetrics {
  if (scenes.length === 0) {
    return {
      totalMs: 0,
      sceneIdx: 0,
      sceneStartMs: 0,
      sceneDurationMs: 0,
      sceneElapsedMs: 0,
      sceneProgress: 0,
    };
  }
  const totalMs = sceneStartMsAt(scenes, scenes.length);
  const clampedMs = Math.max(0, Math.min(playheadMs, totalMs));
  let acc = 0;
  for (let i = 0; i < scenes.length; i++) {
    const dur = Math.max(100, scenes[i].profile.duration_ds * 100);
    if (clampedMs < acc + dur || i === scenes.length - 1) {
      const elapsed = Math.max(0, Math.min(dur, clampedMs - acc));
      return {
        totalMs,
        sceneIdx: i,
        sceneStartMs: acc,
        sceneDurationMs: dur,
        sceneElapsedMs: elapsed,
        sceneProgress: Math.max(0, Math.min(1, elapsed / dur)),
      };
    }
    acc += dur;
  }
  return {
    totalMs,
    sceneIdx: 0,
    sceneStartMs: 0,
    sceneDurationMs: scenes[0].profile.duration_ds * 100,
    sceneElapsedMs: 0,
    sceneProgress: 0,
  };
}

/** Smooth wall-clock interval transport (immune to occluded/Xvfb rAF suspension). */
export function usePlaybackClock(
  scenes: readonly StoredRecord<VideoSceneProfile>[],
  opts: { keyboardShortcuts?: boolean } = {},
) {
  const [playing, setPlaying] = useState(false);
  const [playheadMs, setPlayheadMs] = useState(0);
  const [manualIdx, setManualIdx] = useState(0);
  const playheadRef = useRef(0);

  const metrics = playing
    ? computeTimelineState(scenes, playheadMs)
    : (() => {
        const safeIdx = Math.max(0, Math.min(manualIdx, Math.max(0, scenes.length - 1)));
        const start = sceneStartMsAt(scenes, safeIdx);
        const dur = scenes[safeIdx] ? Math.max(100, scenes[safeIdx].profile.duration_ds * 100) : 0;
        const clamped = Math.max(start, Math.min(playheadMs, start + dur));
        const elapsed = clamped >= start ? clamped - start : 0;
        return {
          totalMs: sceneStartMsAt(scenes, scenes.length),
          sceneIdx: safeIdx,
          sceneStartMs: start,
          sceneDurationMs: dur,
          sceneElapsedMs: elapsed,
          sceneProgress: dur > 0 ? Math.max(0, Math.min(1, elapsed / dur)) : 0,
        };
      })();

  useEffect(() => {
    if (!playing || scenes.length === 0) return;
    let lastTs = Date.now();
    const totalMs = sceneStartMsAt(scenes, scenes.length);
    const timer = window.setInterval(() => {
      const now = Date.now();
      const step = advancePlayhead(playheadRef.current, now - lastTs, totalMs);
      lastTs = now;
      playheadRef.current = step.nextMs;
      if (step.finished) {
        setPlayheadMs(0);
        setManualIdx(0);
        setPlaying(false);
        window.clearInterval(timer);
        return;
      }
      setPlayheadMs(step.nextMs);
    }, 33);
    return () => window.clearInterval(timer);
  }, [playing, scenes]);

  const selectScene = useCallback(
    (idx: number) => {
      const clamped = Math.max(0, Math.min(idx, Math.max(0, scenes.length - 1)));
      const start = sceneStartMsAt(scenes, clamped);
      setPlaying(false);
      setManualIdx(clamped);
      playheadRef.current = start;
      setPlayheadMs(start);
    },
    [scenes],
  );

  const seekMs = useCallback(
    (ms: number) => {
      const state = computeTimelineState(scenes, ms);
      const bounded = Math.max(0, Math.min(ms, state.totalMs));
      setManualIdx(state.sceneIdx);
      playheadRef.current = bounded;
      setPlayheadMs(bounded);
    },
    [scenes],
  );

  const togglePlay = useCallback(() => {
    if (scenes.length === 0) return;
    setPlaying((wasPlaying) => {
      if (!wasPlaying && playheadRef.current >= sceneStartMsAt(scenes, scenes.length) - 50) {
        setManualIdx(0);
        playheadRef.current = 0;
        setPlayheadMs(0);
      }
      return !wasPlaying;
    });
  }, [scenes]);

  useEffect(() => {
    if (!opts.keyboardShortcuts) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.code === "Space") {
        e.preventDefault();
        togglePlay();
      } else if (e.code === "ArrowLeft") {
        e.preventDefault();
        selectScene(metrics.sceneIdx - 1);
      } else if (e.code === "ArrowRight") {
        e.preventDefault();
        selectScene(metrics.sceneIdx + 1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [opts.keyboardShortcuts, metrics.sceneIdx, selectScene, togglePlay]);

  return {
    playing,
    playheadMs,
    playheadDs: Math.round(playheadMs / 100),
    sceneIdx: metrics.sceneIdx,
    sceneElapsedMs: metrics.sceneElapsedMs,
    sceneProgress: metrics.sceneProgress,
    totalMs: metrics.totalMs,
    totalDs: Math.round(metrics.totalMs / 100),
    selectScene,
    seekMs,
    togglePlay,
  };
}
