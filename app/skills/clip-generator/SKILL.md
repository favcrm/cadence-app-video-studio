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
3. **Generate & check status safely (avoid loop-guard lockouts):**
   - Call built-in `media_generate` with `kind: "video"`, a visual-only `prompt` grounded in Brand Kit visual direction, matching `aspectRatio`, `duration` (`4` | `6` | `8` | `10`), and optional `audio: true`.
   - Call built-in `job_status` (`{ jobId: job.jobId }`) **at most 1–2 times** per turn (video generation takes ~1–3 minutes asynchronously; repeated identical polls in one turn hit the loop guard).
   - If the job is still `queued` or `running`, either save `job_id` + `job_state: "rendering"` on the scene right away or tell the user the job is rendering and attach `media_ref` in a follow-up turn once `"Your video is ready"` appears.
4. **Insert into the scene using direct `app_call`:**
   - Use **direct `app_call`** (`records.update` on `video_scenes` with `expected_revision`, or `records.batch` with a new `audit_events` `scene_edited` record — prefer direct `app_call` over `stage_action_batch` for single-scene attachments).
   - Keep `source: "Seedance 2.5"` as the underlying v1 storage enum value for `AI Video`, and ALWAYS set `video_model` to the actual model name returned by `media_generate` / `job_status` (for example `"bytedance/seedance-2-mini"` — or omit `video_model` only if none was returned), plus `job_id`, `job_state: "ready"`, `media_ref`, and `asset_wiki_path` / `asset_sha256` if returned.
   - To insert a brand-new generated scene into a project, use `records.create` on `video_scenes` (with unique `scene_key` and next `sort_order`).
5. **Show live result in Chat Canvas:**
   - Call `canvas_open` with `app: "video-studio"`, `view: "project"`, `params: { id: "<project_key>", mode: "edit" }`.
