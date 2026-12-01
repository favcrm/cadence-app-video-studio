---
name: video-render-handoff
description: Register verified Workspace R2 MP4 render pointers in video_renders and coordinate handoff to Social Content or Ads Studio.
---

# Video Render & Handoff

Use this skill to track render pointers in `video_renders` and hand finished MP4 pointers to **Social Content** or **Ads Studio**.

## Rules

1. **Pointers only in `app-storage/v1`:** Never store binary video bytes in `video_renders` or `video_scenes`. Always record verified `wiki_path`, `sha256` (64-hex), `size_bytes`, and `cost_micros`.
2. **Never claim a live render or publish happened** unless a verified host receipt confirms it.
3. Pair each new `video_renders` entry with an `audit_events` (`render_registered` or `social_handoff`) entry via `records.batch`.
4. To inspect a project's render library in Chat Canvas, call `canvas_open` with `app: "video-studio"`, `view: "project"`, `params: { id: "<project_key>", mode: "preview" }`.
