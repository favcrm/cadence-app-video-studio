---
app: video-studio
title: Video Studio
version: '0.5.0'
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
  about: Video Studio turns prompts, motion templates, and Social Content drafts into multi-scene short-form video storyboards. Edit scenes, timing, zh-HK/EN captions, and audio tracks in a compact storyboard workbench; share Workspace Brand Kits (global/brands) with Social Content; preview and quick-edit directly in Chat Canvas; and keep all rendered MP4 custody pointers verified in Workspace Files.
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
      summary: 將提示詞、動態範本與 Social Content 草稿轉換為多分鏡短片；共享工作區品牌資料夾（global/brands），支援對話畫布預覽與快速編輯，並把成片指標安全存放於工作區檔案。
  changes:
    - version: '0.5.0'
      notes:
        - Open an editable project in the full video editor from Projects when enabled for the workspace
        - Keep storyboard and MP4 export available in the existing workbench
    - version: '0.4.2'
      notes:
        - Use the same scene timing for the playable portrait preview and the downloaded MP4
        - Re-export a saved edit with the updated renderer; earlier MP4s stay downloadable
    - version: '0.4.1'
      notes:
        - Keep whole words together in exported captions whenever they fit on a line
        - Re-export an existing edit to get the corrected captions; earlier MP4s stay downloadable
    - version: '0.4.0'
      notes:
        - Drag to reorder or trim scenes, or use the timeline buttons with a keyboard
        - Attach verified Workspace clips without leaving Studio
        - Export and download a silent portrait MP4 for an exact saved edit
    - version: '0.3.0'
      notes:
        - Open Video Studio to a portrait-first Projects gallery with templates, blank projects, and recent drafts
        - Import an editable storyboard from an assigned ticket as a private project draft
        - Use shared storyboard tools across Chat, Workspace MCP, and the hosted CLI
    - version: '0.2.3'
      notes:
        - Declare media.artifact.read so generated video clips stream directly into the preview player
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

The app bundle owns the `storyboard-editor` skill and its shared record actions.
Use `app_describe` and `app_skill` in Chat or Workspace MCP, or `cadence app describe`
and `cadence app skill` in the hosted CLI. Call the same declared `records.*` operations
with `app_call` or `cadence app call`. Video records keep their owner-only access rules,
and writes through these interfaces are staged for owner approval. Chat alone can open
a saved project directly in Canvas.

For a new storyboard requested on an assigned ticket, use `ticket-storyboard`
to return an editable storyboard on that ticket. The owner can paste it into
**Projects → Import storyboard** without granting the agent access to private
project records or starting another app run.

## Third-party notice

MP4 encoding uses unmodified [Mediabunny 1.66.5 source](https://registry.npmjs.org/mediabunny/-/mediabunny-1.66.5.tgz)
under the [Mozilla Public License 2.0](https://www.mozilla.org/MPL/2.0/).
