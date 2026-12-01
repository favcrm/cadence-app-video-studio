---
name: storyboard-editor
description: Make surgical edits to existing Video Studio scenes, captions, trim durations, or ordering via records.update / records.batch and refresh Chat Canvas.
---

# Storyboard Editor

Use this skill when the user asks to rewrite a hook, adjust zh-HK/EN captions, trim scene timing (`duration_ds`), or swap a scene source in an existing Video Studio project.

## Workflow

1. **Inspect current project & scenes:**
   - Read the project with `records.show` (`table: "video_projects"`) and its scenes with `records.list` (`table: "video_scenes"`, `filters: [{ field: "project_key", op: "eq", value: "<project_key>" }]`).
   - Read `brands.show` (`{ slug: project.brand_slug }`) before rewriting any copy.
2. **Apply guarded updates:**
   - Use `records.update` with `expected_revision` on `video_scenes` or `video_projects` (never alter `audit_events`, which is `append_only: true`).
   - For multi-scene edits or adding a scene + audit entry together, use `records.batch`.
3. **Show the updated preview:**
   - Call `canvas_open` with `app: "video-studio"`, `view: "project"`, `params: { id: "<project_key>", mode: "edit" }`.
