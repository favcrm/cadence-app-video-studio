import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { parseStoryboard } from "../../src/domain/storyboard.ts";

const reference = readFileSync(new URL("../../app/skills/ticket-storyboard/references/storyboard-format.md", import.meta.url), "utf8");
const fences = [...reference.matchAll(/```json\n([\s\S]*?)\n```/g)];
const fixture = fences[0]?.[0];
const draft = JSON.parse(fences[0]?.[1] ?? "null");
const parse = (value) => parseStoryboard(JSON.stringify(value));
const copy = () => structuredClone(draft);

describe("ticket storyboard import", () => {
  test("the skill's single example is accepted as fenced or raw JSON, preserving CJK and scene order", () => {
    expect(fences).toHaveLength(1);
    expect(parseStoryboard(` \n${fixture}\n `)).toEqual({ ok: true, draft });
    expect(parse(draft)).toEqual({ ok: true, draft });
    expect(draft.scenes.map((scene) => scene.title)).toEqual(["開場", "沖泡", "結尾"]);
  });

  test("bounds input by UTF-8 bytes before parsing", () => {
    expect(parseStoryboard(" ".repeat(8 * 1024 + 1))).toEqual({ ok: false, code: "size" });
    expect(parseStoryboard("茶".repeat(2731))).toEqual({ ok: false, code: "size" });
    expect(parseStoryboard(" ".repeat(8 * 1024))).toEqual({ ok: false, code: "json" });
  });

  test("rejects malformed or multiple blocks and prose", () => {
    for (const input of ["{", `explanation\n${fixture}`, `${fixture}\n${fixture}`, fixture.replace("```json", "```JSON")]) {
      expect(parseStoryboard(input)).toEqual({ ok: false, code: "json" });
    }
  });

  test("validates closed top-level schema, title, aspect, and scene count", () => {
    for (const change of [
      (x) => { x.contract = "video-storyboard/v2"; },
      (x) => { x.title = "  "; },
      (x) => { x.title = "x".repeat(161); },
      (x) => { x.title = "bad\nname"; },
      (x) => { x.aspect = "4:3"; },
      (x) => { x.scenes = []; },
      (x) => { x.scenes = Array(13).fill(x.scenes[0]); },
      (x) => { x.project_key = "external"; },
      (x) => { delete x.title; },
    ]) {
      const input = copy(); change(input);
      expect(parse(input)).toEqual({ ok: false, code: "format" });
    }
    const input = copy(); input.title = "  標題  "; input.scenes[0].title = "  第一幕  ";
    const result = parse(input);
    expect(result.ok).toBe(true);
    expect(result.draft.title).toBe("標題");
    expect(result.draft.scenes[0].title).toBe("第一幕");
  });

  test("rejects invalid scene fields at the correct one-based index", () => {
    for (const change of [
      (s) => { s.title = " "; },
      (s) => { s.title = "x".repeat(121); },
      (s) => { s.prompt = "x".repeat(1201); },
      (s) => { s.hook = "x".repeat(49); },
      (s) => { s.caption = "x".repeat(121); },
      (s) => { s.caption = "bad\u007ftext"; },
      (s) => { s.prompt = null; },
      (s) => { s.duration_ds = 14; },
      (s) => { s.duration_ds = 101; },
      (s) => { s.duration_ds = 16; },
      (s) => { s.duration_ds = 15.5; },
      (s) => { s.source = "HyperFrames"; },
      (s) => { s.video_model = "provider-model"; },
      (s) => { s.media_ref = "media"; },
      (s) => { s.asset_wiki_path = "path"; },
      (s) => { s.est_cost_micros = 0; },
      (s) => { s.scene_key = "id"; },
      (s) => { delete s.hook; },
    ]) {
      const input = copy(); change(input.scenes[1]);
      expect(parse(input)).toEqual({ ok: false, code: "scene", scene: 2 });
    }
    for (const duration of [15, 100]) {
      const input = copy(); input.scenes[0].duration_ds = duration;
      expect(parse(input).ok).toBe(true);
    }
  });
});
