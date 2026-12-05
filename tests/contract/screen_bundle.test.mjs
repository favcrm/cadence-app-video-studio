import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "../..");
const screenDir = resolve(root, "app/screens/video-studio");

const sha256 = (buf) => `sha256:${createHash("sha256").update(buf).digest("hex")}`;

describe("video-studio built screen bundle contract", () => {
  test("screens.json hashes, operations, views, and offline safety hold", () => {
    expect(existsSync(resolve(screenDir, "screens.json"))).toBe(true);
    const decl = JSON.parse(readFileSync(resolve(screenDir, "screens.json"), "utf8"));

    expect(decl.contract).toBe("app-screens/v2");
    expect(decl.app).toBe("video-studio");
    expect(decl.host_contract).toBe("screen-records.v1");
    expect(decl.entry).toBe("client.js");
    expect(decl.startup).toEqual(["runtime.js", "client.js"]);
    expect(decl.operations).toEqual([
      "records.list",
      "records.show",
      "records.create",
      "records.update",
      "records.batch",
      "brands.list",
      "brands.show",
      "screen.route.patch",
      "media.artifact.read",
    ]);
    expect(decl.views.map((v) => v.id)).toEqual(["project", "library"]);

    let total = 0;
    for (const asset of decl.assets) {
      const body = readFileSync(resolve(screenDir, asset.name));
      expect(body.length).toBe(asset.size);
      expect(sha256(body)).toBe(asset.sha256);
      total += body.length;
    }
    expect(total).toBeLessThanOrEqual(512 * 1024);

    const clientJs = readFileSync(resolve(screenDir, "client.js"), "utf8");
    const runtimeJs = readFileSync(resolve(screenDir, "runtime.js"), "utf8");
    const combined = `${runtimeJs}\n${clientJs}`;
    // Mediabunny emits these spec links as codec validation error text, not requests.
    const codecDiagnosticUrls = new Set([
      "https://www.webmproject.org/vp9/mp4/.",
      "https://aomediacodec.github.io/av1-isobmff/.",
      "https://www.w3.org/TR/webcodecs-aac-codec-registration/.",
      "https://www.w3.org/TR/webcodecs-vorbis-codec-registration/.",
      "https://www.w3.org/TR/webcodecs-flac-codec-registration/.",
    ]);
    const urls = [...combined.matchAll(/https?:\/\/[^\s"'`)\\]+/g)]
      .map((m) => m[0])
      .filter((u) => !u.startsWith("http://www.w3.org/") && !u.startsWith("https://react.dev/errors") && !codecDiagnosticUrls.has(u));
    expect(urls).toEqual([]);

    for (const forbidden of ["localStorage", "sessionStorage", "document.cookie", "XMLHttpRequest", "WebSocket", "eval("]) {
      expect(clientJs.includes(forbidden)).toBe(false);
    }

    const appMd = readFileSync(resolve(root, "app/app.md"), "utf8");
    expect(appMd).toContain("contracts: {app-screens: [1], screen-records: [1], screen-startup: [1], app-storage: [1]}");
  });
});
