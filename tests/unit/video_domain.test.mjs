import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { channel } from "../../src/bridge/channel.ts";
import { bindBridgeScope } from "../../src/bridge/scope.ts";
import { loadWorkspaceData } from "../../src/features/video/records.ts";
import { ProjectsTab } from "../../src/features/video/ProjectsTab.tsx";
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

describe("workspace records and project covers", () => {
  const scope = { installId: "install", digest: "digest" };
  const bindTestScope = () => bindBridgeScope({
    getState: () => ({ status: "ready", surface: { readOnly: false } }),
    getSnapshot: () => ({ scope: { installId: scope.installId }, digest: scope.digest, actions: ["records.list"], presentationLocale: "en", route: null }),
    subscribe: () => () => {},
  });
  afterEach(() => bindBridgeScope(channel.bridge));

  test("traverses host cursors and refreshes only the changed collection", async () => {
    bindTestScope();
    const rows = Object.fromEntries(["video_projects", "video_scenes", "video_renders"].map((table) => [
      table,
      Array.from({ length: 101 }, (_, index) => ({
        id: `${table}_${index}`, revision: 1,
        profile: { project_key: index === 100 ? "target" : "other", sort_order: index, archived: false },
      })),
    ]));
    const call = spyOn(channel, "call").mockImplementation(async (_scope, _verb, args) => {
      const page = args.cursor ? rows[args.table].slice(100) : rows[args.table].slice(0, 100);
      return { records: page, next_cursor: args.cursor ? null : `${args.table}_99`, truncated: !args.cursor };
    });
    try {
      const data = await loadWorkspaceData(scope);
      expect(data.projects[100].profile.project_key).toBe("target");
      expect(data.scenes[100].profile.project_key).toBe("target");
      expect(data.renders[100].profile.project_key).toBe("target");
      expect(call).toHaveBeenCalledTimes(6);
      expect(call.mock.calls.some(([, , args]) => args.table === "audit_events")).toBe(false);
      call.mockClear();
      const refreshed = await loadWorkspaceData(scope, data, "scenes");
      expect(refreshed.renders).toBe(data.renders);
      expect(refreshed.scenes[100].id).toBe("video_scenes_100");
      expect(call).toHaveBeenCalledTimes(2);
      expect(call.mock.calls.every(([, , args]) => args.table === "video_scenes")).toBe(true);
    } finally { call.mockRestore(); }
  });

  test("rejects a repeated host cursor rather than returning incomplete data", async () => {
    bindTestScope();
    const call = spyOn(channel, "call").mockResolvedValue({ records: [], next_cursor: "same", truncated: true });
    try {
      await expect(loadWorkspaceData(scope)).rejects.toThrow("Workspace records could not be read.");
    } finally { call.mockRestore(); }
  });

  test("project cover follows saved order, skipping stale IDs", () => {
    const projects = [{
      id: "p", revision: 1,
      profile: { project_key: "p", title: "Project", brand_slug: "default", aspect: "9:16", status: "draft", scene_order_json: ["stale", "second", "first"] },
    }];
    const scenes = ["first", "second"].map((id, index) => ({
      id, revision: 1, profile: { project_key: "p", title: id, hook: id, duration_ds: 20, sort_order: index, art_kind: id },
    }));
    const html = renderToStaticMarkup(createElement(ProjectsTab, { projects, scenes, onOpenProject() {} }));
    expect(html).toContain('data-art="second"');
    expect(html).toContain('vs-project-cover-copy">second</span>');
  });
});
