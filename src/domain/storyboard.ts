import type { VideoAspect } from "./video";

export interface StoryboardScene {
  title: string;
  prompt: string;
  hook: string;
  caption: string;
  duration_ds: number;
}

export interface StoryboardDraft {
  contract: "video-storyboard/v1";
  title: string;
  aspect: VideoAspect;
  scenes: StoryboardScene[];
}

export type StoryboardParseResult =
  | { ok: true; draft: StoryboardDraft }
  | { ok: false; code: "size" | "json" | "format" }
  | { ok: false; code: "scene"; scene: number };

const controlChars = /[\u0000-\u001f\u007f-\u009f]/;
// Keep the pasted handoff small; the request also carries generated record metadata.
const maxImportBytes = 8 * 1024;

function objectWithKeys(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const actual = Object.keys(value);
  return actual.length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

function text(value: unknown, max: number, required = false): value is string {
  return typeof value === "string" && !controlChars.test(value) &&
    (required ? value.trim().length > 0 && value.trim().length <= max : value.length <= max);
}

export function parseStoryboard(input: string): StoryboardParseResult {
  if (input.length > maxImportBytes || new TextEncoder().encode(input).byteLength > maxImportBytes) {
    return { ok: false, code: "size" };
  }
  const trimmed = input.trim();
  const fenced = /^```json\s*\n([\s\S]*?)\n```\s*$/.exec(trimmed);
  let value: unknown;
  try {
    value = JSON.parse(fenced ? fenced[1] : trimmed);
  } catch {
    return { ok: false, code: "json" };
  }

  if (!objectWithKeys(value, ["contract", "title", "aspect", "scenes"]) ||
      value.contract !== "video-storyboard/v1" || !text(value.title, 160, true) ||
      (value.aspect !== "9:16" && value.aspect !== "16:9" && value.aspect !== "1:1") ||
      !Array.isArray(value.scenes) || value.scenes.length < 1 || value.scenes.length > 12) {
    return { ok: false, code: "format" };
  }

  const scenes: StoryboardScene[] = [];
  for (const [index, scene] of value.scenes.entries()) {
    if (!objectWithKeys(scene, ["title", "prompt", "hook", "caption", "duration_ds"]) ||
        !text(scene.title, 120, true) || !text(scene.prompt, 1200) ||
        !text(scene.hook, 48) || !text(scene.caption, 120) ||
        typeof scene.duration_ds !== "number" || !Number.isInteger(scene.duration_ds) ||
        scene.duration_ds < 15 || scene.duration_ds > 100 || scene.duration_ds % 5 !== 0) {
      return { ok: false, code: "scene", scene: index + 1 };
    }
    scenes.push({ title: scene.title.trim(), prompt: scene.prompt, hook: scene.hook, caption: scene.caption, duration_ds: scene.duration_ds });
  }
  return { ok: true, draft: { contract: "video-storyboard/v1", title: value.title.trim(), aspect: value.aspect, scenes } };
}
