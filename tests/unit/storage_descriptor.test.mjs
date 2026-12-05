import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "../..");

describe("video-studio app-storage/v1 descriptor", () => {
  test("declares exact raw-byte sha256 and owner-only tables with append_only audit_events", () => {
    const descriptor = JSON.parse(readFileSync(resolve(root, "app/app-storage.json"), "utf8"));
    expect(descriptor.contract).toBe("app-storage/v1");
    expect(descriptor.app).toBe("video-studio");
    expect(descriptor.default_table).toBe("video_projects");
    expect(descriptor.schema_version).toBe(3);
    expect(descriptor.compatible_schema_versions).toEqual([1, 2, 3]);
    expect(descriptor.migrations).toHaveLength(3);

    for (const mig of descriptor.migrations) {
      const migBytes = readFileSync(resolve(root, "app", mig.path));
      const expectedSha = `sha256:${createHash("sha256").update(migBytes).digest("hex")}`;
      expect(mig.sha256).toBe(expectedSha);
    }

    expect(descriptor.tables.video_projects.read_role).toBe("owner");
    expect(descriptor.tables.video_scenes.references[0]).toEqual({
      column: "project_key",
      table: "video_projects",
      key: "project_key",
    });
    expect(descriptor.tables.video_renders.references[0]).toEqual({
      column: "project_key",
      table: "video_projects",
      key: "project_key",
    });
    expect(descriptor.tables.audit_events.append_only).toBe(true);
  });
});
