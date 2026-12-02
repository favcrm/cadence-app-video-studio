import { describe, expect, test } from "bun:test";
import {
  isPlayableVideoRef,
  sceneModelLabel,
  sceneSourceLabel,
} from "../../src/domain/video.ts";
import {
  advancePlayhead,
  computeTimelineState,
  sceneStartMsAt,
} from "../../src/features/video/playback.ts";

describe("video-studio playback timeline and model labels", () => {
  test("computeTimelineState maps continuous milliseconds to exact scene & progress", () => {
    const scenes = [
      { profile: { duration_ds: 30 } }, // 0..3000ms
      { profile: { duration_ds: 50 } }, // 3000..8000ms
    ];
    expect(sceneStartMsAt(scenes, 0)).toBe(0);
    expect(sceneStartMsAt(scenes, 1)).toBe(3000);
    expect(sceneStartMsAt(scenes, 2)).toBe(8000);

    const mid1 = computeTimelineState(scenes, 1500);
    expect(mid1.sceneIdx).toBe(0);
    expect(mid1.sceneElapsedMs).toBe(1500);
    expect(mid1.sceneProgress).toBeCloseTo(0.5);

    const mid2 = computeTimelineState(scenes, 4000);
    expect(mid2.sceneIdx).toBe(1);
    expect(mid2.sceneElapsedMs).toBe(1000);
    expect(mid2.sceneProgress).toBeCloseTo(0.2);

    const step1 = advancePlayhead(0, 120, 8000);
    expect(step1).toEqual({ nextMs: 120, finished: false });
    const stepEnd = advancePlayhead(7950, 100, 8000);
    expect(stepEnd).toEqual({ nextMs: 0, finished: true });
  });

  test("sceneSourceLabel and sceneModelLabel avoid hardcoded vendor coupling", () => {
    expect(sceneSourceLabel("Seedance 2.5", "en")).toBe("AI Video");
    expect(sceneSourceLabel("HyperFrames", "en")).toBe("Motion Card");
    expect(sceneSourceLabel("Upload R2", "en")).toBe("Clip Asset");
    expect(sceneModelLabel({ source: "Seedance 2.5", video_model: null }, "en")).toBe(
      "Default model (auto)",
    );
    expect(
      sceneModelLabel({ source: "Seedance 2.5", video_model: "bytedance/seedance-2-5" }, "en"),
    ).toBe("bytedance/seedance-2-5");
    expect(isPlayableVideoRef("https://cdn.example.test/clip.mp4")).toBe(true);
    expect(isPlayableVideoRef("med_12345")).toBe(false);
  });
});
