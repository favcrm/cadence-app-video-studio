---
name: storyboard-editor
description: Manage Video Studio projects and scenes autonomously — edit prompts/hooks/captions/timing/models, add/duplicate/reorder/archive scenes or projects, and refresh Chat Canvas.
---

# Storyboard Editor

Use this skill when the user asks to edit copy, rewrite hooks, adjust zh-HK/EN captions, add/duplicate/reorder/remove scenes, change aspect ratio/audio, or archive/restore Video Studio projects.

## Workflow

1. **Inspect current project & scenes:**
   - Read the project with `records.show` (`table: "video_projects"`) and its scenes with `records.list` (`table: "video_scenes"`, `filters: [{ field: "project_key", op: "eq", value: "<project_key>" }]`).
   - Read `brands.show` (`{ slug: project.brand_slug }`) before rewriting any copy.
2. **Apply guarded updates (`records.create` / `records.update` / `records.batch`):**
   - **Edit scene / timing / model:** Call `records.update` on `video_scenes` with `expected_revision` (e.g. `hook`, `caption`, `prompt`, `duration_ds`, `motion`, `transition`, `video_model`, `media_ref`).
   - **Add or duplicate scene:** Call `records.create` (or `records.batch` with `audit_events`) on `video_scenes` with a unique `scene_key`, `project_key`, next `sort_order`, and `archived: false`.
   - **Reorder scenes:** Update `sort_order` across the affected scenes via `records.update` / `records.batch`.
   - **Remove scene or archive project:** Because `app-storage/v1` has no hard-delete verb, set `archived: true` via `records.update` on `video_scenes` or `video_projects` (set `archived: false` to restore).
   - **Never modify existing `audit_events` rows** (`append_only: true`); append a new event instead.
3. **Refresh preview:**
   - Call `canvas_open` with `app: "video-studio"`, `view: "project"`, `params: { id: "<project_key>", mode: "edit" }`.
