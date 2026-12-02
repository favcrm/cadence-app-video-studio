import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, test } from "bun:test";
import {
  isMediaArtifactRef,
  isPlayableVideoRef,
  sceneModelLabel,
  sceneSourceLabel,
} from "../../src/domain/video.ts";
import { createMediaArtifactResolver } from "../../src/features/video/mediaArtifact.ts";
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
    expect(isMediaArtifactRef(`med_clip_1.${"a".repeat(64)}`)).toBe(true);
    expect(isMediaArtifactRef("med_12345")).toBe(false);
  });

  test("createMediaArtifactResolver caches, deduplicates in-flight fetches, and ignores invalid payloads", async () => {
    const validRef = `med_c277bb17.${"7".repeat(64)}`;
    let calls = 0;
    const savedCreate = URL.createObjectURL;
    const savedRevoke = URL.revokeObjectURL;
    let nextId = 0;
    const revoked = [];
    URL.createObjectURL = () => `blob:test-${++nextId}`;
    URL.revokeObjectURL = (url) => revoked.push(url);
    try {
      const resolver = createMediaArtifactResolver(async (ref) => {
        calls += 1;
        if (ref !== validRef) return null;
        return { bytes: new Uint8Array([1, 2, 3, 4]).buffer, mime_type: "video/mp4" };
      });
      const [u1, u2] = await Promise.all([resolver.resolve(validRef), resolver.resolve(validRef)]);
      expect(calls).toBe(1);
      expect(u1).toBe("blob:test-1");
      expect(u2).toBe("blob:test-1");
      expect(await resolver.resolve(validRef)).toBe("blob:test-1");
      expect(calls).toBe(1);
      expect(await resolver.resolve("not-a-ref")).toBeNull();
      resolver.revokeAll();
      expect(revoked).toEqual(["blob:test-1"]);
      expect(resolver.peek(validRef)).toBeUndefined();
    } finally {
      URL.createObjectURL = savedCreate;
      URL.revokeObjectURL = savedRevoke;
    }
  });

  test("clip-generator skill avoids loop-guard polling and uses direct app_call + video_model", () => {
    const skill = readFileSync(
      resolve(import.meta.dirname, "../../app/skills/clip-generator/SKILL.md"),
      "utf8",
    );
    expect(skill).toContain("at most 1–2 times");
    expect(skill).toContain("direct `app_call`");
    expect(skill).toContain("video_model");
    expect(skill).toContain('job_state: "rendering"');
  });
});
