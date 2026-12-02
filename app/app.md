---
app: video-studio
title: Video Studio
version: '0.2.2'
summary: Storyboard and scene video studio for AI Reels, brand-safe captions, animated playback, default-model AI clip insertion, and R2 media pointers.
needs:
  connections: []
  requires:
    contracts: {app-screens: [1], screen-records: [1], screen-startup: [1], app-storage: [1]}
listing:
  tagline: Generate, edit, and brand-check short-form videos with storyboard scenes
  category: marketing
  tags: [video, reels, social, creative]
  icon: assets/video-studio.svg
  publisher:
    name: Cadence
  about: Video Studio turns prompts, HyperFrames motion templates, and Social Content drafts into multi-scene short-form video storyboards. Edit scenes, timing, zh-HK/EN captions, and audio tracks in a compact storyboard workbench; share Workspace Brand Kits (global/brands) with Social Content; preview and quick-edit directly in Chat Canvas; and keep all rendered MP4 custody pointers verified in Workspace Files.
  can:
    - Author and edit multi-scene storyboards in 9:16, 16:9, and 1:1 formats
    - Share Workspace Brand Kits (global/brands) and guardrails with Social Content
    - Preview and quick-edit scenes inline inside Chat Canvas (canvas_open)
    - Expose storyboard operations and specialist skills to Agent Chat UI, MCP, and CLI
  screenshots: []
  setup: []
  data:
    stores:
      - Video projects, storyboard scenes, and audio/caption metadata
      - Verified Workspace R2 render pointers (wiki_path and sha256 only) and append-only audit events
    personal: false
  i18n:
    zh-TW:
      title: 影片工作室
      tagline: 以分鏡與品牌規範生成及剪輯短片，支援畫布即時預覽與微調
      summary: 將提示詞、HyperFrames 動態範本與 Social Content 草稿轉換為多分鏡短片；共享工作區品牌資料夾（global/brands），支援對話畫布預覽與快速編輯，並把成片指標安全存放於工作區檔案。
  changes:
    - version: '0.2.2'
      notes:
        - Guide clip generation to record video model, limit status polling, and prefer direct app calls
        - Add client media artifact blob loader for generated video playback when host support is enabled
    - version: '0.2.1'
      notes:
        - Fix Play transport timer with wall-clock interval so playback never stalls
    - version: '0.2.0'
      notes:
        - Remove duplicate top tabs and rely on sidebar navigation with inline project switching
        - Fix project open routing by patching host record_id cleanly
        - Upgrade playback with 60fps animation, scrubbable timeline, transitions, and video playback
        - Add workspace default video model support, clip attachment refs, archiving, and clip-generator skill
    - version: '0.1.1'
      notes:
        - Declare screen.route.patch in screens.json so tab switching and post-create navigation succeed without 403 refusal
        - Allow Templates and Brand tabs to render when the workspace has zero projects
    - version: '0.1.0'
      notes:
        - Launch Video Studio v0.1.0 storyboard workbench with app-storage/v1 schema and Chat Canvas views
        - Wire shared Workspace Brand Kit reads (brands.list / brands.show) matching Social Content ACLs
        - Bundle four specialist skills for Agent Chat UI, Workspace MCP, and CLI discovery
      keeps: Initial release
---

# Video Studio

Video Studio (`video-studio`) provides a compact storyboard and scene editor
under `screens/video-studio/` with four sections: **Studio**, **Projects**,
**Templates**, and **Brand**, plus two `canvas_open` views (`project` and
`library`) for Chat Canvas preview and quick inline editing.

Shared controls come from `@cadence/screen-ui` and `@cadence/app-kit@0.8.0`
(`screen.v2`, `screen-records.v1`, `screen-surfaces.v1`, `screen-canvas.v1`,
`screen-route-params.v1`, `screen-locale.v1`).

## Storage & Brand Architecture

Four owner-only tables live in `app-storage.json` (`storage/001-initial.json`):
- `video_projects` (default table, immutable `project_key`)
- `video_scenes` (references `video_projects.project_key`, integer deciseconds `duration_ds`)
- `video_renders` (references `video_projects.project_key`, metadata + `wiki_path` + `sha256` pointers only — binary `.mp4` files live in Workspace Files R2)
- `audit_events` (`append_only` journal)

All costs use integer micro-units (`*_micros`). Shared Workspace Brand Kits
(`global/brands/<slug>/`) are read via `brands.list` and `brands.show` under
the same `{ kind: "shared" }` Wiki ACLs as Social Content.

## Assistant, MCP & CLI Access

Bundled skills under `app/skills/` (`video-director`, `storyboard-editor`,
`hyperframes-template`, `video-render-handoff`) are automatically exposed via
`app_skill`, `workspace_app_skill`, and CLI `app_skill`. Storyboard reads and
writes use `records.*` (`screen-records.v1`) and `brands.list` / `brands.show`,
followed by `canvas_open` (`app: "video-studio"`, `view: "project"`, `params: { id }`).
