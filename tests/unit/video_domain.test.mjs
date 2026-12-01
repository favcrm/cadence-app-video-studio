import { describe, expect, test } from "bun:test";
import {
  evaluateBrandCompliance,
  fmtCostMicros,
  fmtDeciseconds,
  projectTotalDs,
  resolutionForAspect,
  STARTER_SEED,
  SYNTHETIC_BRANDS_FALLBACK,
  VIDEO_TEMPLATES,
} from "../../src/domain/video.ts";

describe("video-studio domain logic", () => {
  test("formats deciseconds, cost micros, and aspect resolutions accurately", () => {
    expect(fmtDeciseconds(0)).toBe("00:00.0");
    expect(fmtDeciseconds(185)).toBe("00:18.5");
    expect(fmtDeciseconds(650)).toBe("01:05.0");
    expect(fmtCostMicros(420000)).toBe("$0.42");
    expect(resolutionForAspect("9:16")).toBe("1080x1920");
    expect(resolutionForAspect("1:1")).toBe("1080x1080");
    expect(resolutionForAspect("16:9")).toBe("1920x1080");
    expect(projectTotalDs([{ duration_ds: 35 }, { duration_ds: 55 }])).toBe(90);
  });

  test("evaluates brand guardrails compliance and flags forbidden claims or long captions", () => {
    const brand = SYNTHETIC_BRANDS_FALLBACK.default;
    const clean = evaluateBrandCompliance(
      [{ title: "Scene 1", hook: "18H COLD BREW", caption: "18 小時慢萃 #AcornColdBrew" }],
      brand,
    );
    expect(clean.ok).toBe(true);
    expect(clean.protectedMatches).toContain("#AcornColdBrew");

    const bad = evaluateBrandCompliance(
      [{ title: "Scene 1", hook: "Cures fatigue", caption: "x".repeat(95) }],
      brand,
    );
    expect(bad.ok).toBe(false);
    expect(bad.forbiddenHits).toContain("cures fatigue");
    expect(bad.lengthWarnings.length).toBe(1);
  });

  test("starter seed and templates contain valid synthetic records", () => {
    expect(VIDEO_TEMPLATES.length).toBe(5);
    expect(STARTER_SEED.some((r) => r.table === "video_projects")).toBe(true);
    expect(STARTER_SEED.some((r) => r.table === "video_scenes")).toBe(true);
    expect(STARTER_SEED.some((r) => r.table === "video_renders")).toBe(true);
    expect(STARTER_SEED.some((r) => r.table === "audit_events")).toBe(true);
  });
});
