import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { channel } from "../../src/bridge/channel.ts";
import { bindBridgeScope } from "../../src/bridge/scope.ts";
import { moveSceneOrder, movedSceneIds, orderProjectScenes } from "../../src/features/video/records.ts";
import { clampSceneDuration, sceneDropIndex } from "../../src/features/video/SceneTimeline.tsx";
import { drawCompositionFrame } from "../../src/features/video/composition.ts";

const scenes = ["a", "b", "c", "d"].map((id, index) => ({ id, revision: 1, profile: { sort_order: index + 1 } }));
const project = { id: "project", revision: 7, profile: { title: "Draft" } };
const scope = { installId: "install", digest: "digest" };

function bindTestScope() {
  bindBridgeScope({
    getState: () => ({ status: "ready", surface: { readOnly: false } }),
    getSnapshot: () => ({ scope: { installId: scope.installId }, digest: scope.digest, actions: ["records.update"], presentationLocale: "en", route: null }),
    subscribe: () => () => {},
  });
}
afterEach(() => bindBridgeScope(channel.bridge));

describe("scene timeline", () => {
  test("dragging from an off-center handle crosses other tile centers, not pointer positions", () => {
    const tiles = [0, 100, 250, 350].map((left, i) => ({ getBoundingClientRect: () => ({ left, width: i === 1 ? 150 : 100 }) }));
    expect(sceneDropIndex(0, 0, tiles)).toBe(0);
    expect(sceneDropIndex(0, 3, tiles)).toBe(0);
    expect(sceneDropIndex(0, 124, tiles)).toBe(0);
    expect(sceneDropIndex(0, 125, tiles)).toBe(1);
    expect(sceneDropIndex(0, 350, tiles)).toBe(3);
    expect(sceneDropIndex(3, -225, tiles)).toBe(1);
    expect(sceneDropIndex(3, -350, tiles)).toBe(0);
  });

  test("export renders clean and minimal caption appearances distinctly", () => {
    const draw = (captionStyle) => {
      const fills = [], text = [];
      const ctx = {
        canvas: { width: 720, height: 1280 }, fillStyle: "", shadowColor: "", shadowBlur: 0, shadowOffsetY: 0,
        save() {}, restore() {}, scale() {}, translate() {}, beginPath() {}, rect() {}, clip() {}, roundRect() {},
        fill() { fills.push(this.fillStyle); }, fillRect() {}, measureText(value) { return { width: value.length * 20 }; },
        fillText(value) { text.push({ value, color: this.fillStyle, shadow: this.shadowColor }); },
        createLinearGradient() { return { addColorStop() {} }; }, strokeRect() {},
      };
      const composition = { totalFrames: 1, captionStyle, captionPosition: "center", scenes: [{ startFrame: 0, frames: 1, motion: "static", art: "kinetic", hook: "Hook", caption: "Caption", mediaRef: null }] };
      drawCompositionFrame(ctx, composition, 0);
      return { fills, caption: text.at(-1) };
    };
    expect(draw("clean")).toEqual({ fills: ["rgba(255,255,255,0.94)"], caption: { value: "Caption", color: "#111827", shadow: "" } });
    expect(draw("minimal")).toEqual({ fills: [], caption: { value: "Caption", color: "white", shadow: "rgba(0,0,0,0.9)" } });
  });

  test("moves across multiple scenes and ignores missing IDs and same-position drops", () => {
    expect(movedSceneIds(scenes, "a", 3)).toEqual(["b", "c", "d", "a"]);
    expect(movedSceneIds(scenes, "d", 0)).toEqual(["d", "a", "b", "c"]);
    expect(movedSceneIds(scenes, "b", 1)).toBeNull();
    expect(movedSceneIds(scenes, "missing", 1)).toBeNull();
    expect(scenes.map((scene) => scene.id)).toEqual(["a", "b", "c", "d"]);
  });

  test("allows a complete saved order at the limit but never returns a truncated order", () => {
    const many = Array.from({ length: 101 }, (_, index) => ({ id: `scene_${index}` }));
    const atLimit = movedSceneIds(many.slice(0, 100), "scene_0", 99);
    expect(atLimit).toHaveLength(100);
    expect(atLimit?.at(-1)).toBe("scene_0");
    expect(movedSceneIds(many, "scene_0", 100)).toBeNull();
  });

  test("keeps unnamed scenes in their existing order and ignores stale or duplicate IDs", () => {
    expect(orderProjectScenes(scenes, ["c", "missing", "c", "a"]).map((scene) => scene.id)).toEqual(["c", "a", "b", "d"]);
    expect(orderProjectScenes(scenes, null)).toEqual(scenes);
  });

  test("a rejected revision submits one fenced update and leaves the original order untouched", async () => {
    bindTestScope();
    const call = spyOn(channel, "call").mockRejectedValue(new Error("revision conflict"));
    try {
      await expect(moveSceneOrder(scope, project, scenes, "a", 3)).rejects.toThrow("revision conflict");
      expect(call).toHaveBeenCalledTimes(1);
      expect(call.mock.calls[0][1]).toBe("records.update");
      expect(call.mock.calls[0][2]).toEqual({ table: "video_projects", record_id: "project", expected_revision: 7, profile: { title: "Draft", scene_order_json: ["b", "c", "d", "a"] } });
      expect(scenes.map((scene) => scene.id)).toEqual(["a", "b", "c", "d"]);
    } finally { call.mockRestore(); }
  });

  test("trims use five-decisecond steps within bounds", () => {
    expect(clampSceneDuration(-500)).toBe(15);
    expect(clampSceneDuration(42)).toBe(40);
    expect(clampSceneDuration(48)).toBe(50);
    expect(clampSceneDuration(500)).toBe(100);
  });
});
