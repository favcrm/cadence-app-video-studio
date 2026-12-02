---
name: clip-generator
description: Generate AI video clips via AgenticOS media_generate + job_status using the workspace default video model (or an explicit model if requested) and insert them into Video Studio scenes.
---

# Clip Generator & Scene Insertion

Use this skill when the user asks you to generate, regenerate, or insert an AI video clip for a **Video Studio** (`video-studio`) scene.

## Workflow

1. **Read Brand Kit and target scene:**
   - Call `app_call` on `video-studio` (`records.show` on `video_projects` and `records.list` on `video_scenes`) to confirm `aspect` (`"9:16"` / `"16:9"` / `"1:1"`), scene prompt, `duration_ds`, and `brand_slug`.
   - Read `brands.show` (`{ slug: project.brand_slug }`) for visual tone and forbidden claims.
2. **Choose video model (default first):**
   - Omit `model` when calling `media_generate` so AgenticOS automatically routes to the **workspace default video model**.
   - Only pass `model` if `scene.video_model` is already set or the user explicitly asks to choose a model (call `account_usage` first to list available video models).
3. **Generate & poll the clip:**
   - Call built-in `media_generate` with `kind: "video"`, a visual-only `prompt` grounded in Brand Kit visual direction, matching `aspectRatio`, `duration` (`4` | `6` | `8` | `10`), and optional `audio: true`.
   - Poll built-in `job_status` (`{ jobId: job.jobId }`) until completed and capture the finished clip ref / path.
4. **Insert into the scene atomically:**
   - Use `app_call` (`records.update` on `video_scenes` with `expected_revision`, or `records.batch` with a new `audit_events` `scene_edited` record) setting `source: "Seedance 2.5"`, `video_model: "<model or null>"`, `job_id`, `job_state: "ready"`, `media_ref`, and `asset_wiki_path` / `asset_sha256` if saved in Workspace Files.
   - To insert a brand-new generated scene into a project, use `records.create` on `video_scenes` (with unique `scene_key` and next `sort_order`).
5. **Show live result in Chat Canvas:**
   - Call `canvas_open` with `app: "video-studio"`, `view: "project"`, `params: { id: "<project_key>", mode: "edit" }`.
