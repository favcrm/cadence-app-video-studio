import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { channel } from "../../src/bridge/channel.ts";
import { bindBridgeScope } from "../../src/bridge/scope.ts";
import { moveSceneOrder, movedSceneIds, orderProjectScenes } from "../../src/features/video/records.ts";
import { clampSceneDuration } from "../../src/features/video/SceneTimeline.tsx";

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
  test("moves across multiple scenes and ignores missing IDs and same-position drops", () => {
    expect(movedSceneIds(scenes, "a", 3)).toEqual(["b", "c", "d", "a"]);
    expect(movedSceneIds(scenes, "d", 0)).toEqual(["d", "a", "b", "c"]);
    expect(movedSceneIds(scenes, "b", 1)).toBeNull();
    expect(movedSceneIds(scenes, "missing", 1)).toBeNull();
    expect(scenes.map((scene) => scene.id)).toEqual(["a", "b", "c", "d"]);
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
