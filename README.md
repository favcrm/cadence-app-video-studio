# Cadence Video Studio App (`video-studio` v0.1.0)

AI-first Storyboard & Scene Video Editor for Cadence workspaces (`AOS-847`).

## Capabilities
- **Storyboard & Scene Editor (`Studio` / `Projects` / `Templates` / `Brand`):** Build multi-scene `9:16`, `16:9`, and `1:1` video projects backed by `app-storage/v1` (`video_projects`, `video_scenes`, `video_renders`, `audit_events`).
- **Shared Brand Kits:** Reads `global/brands/<slug>/` (`brand.md`, `guardrails.md`, `examples.md`, `visual.md`, `assets/*`, `_map.json`) via the shared `brands.list` / `brands.show` screen verbs and checks scene copy against brand guardrails.
- **Chat Canvas (`canvas_open`):** Declares `project` and `library` views so agents can open live preview and quick inline hook/caption/duration edits beside Home Chat.
- **Agent Chat UI, MCP, and CLI:** The bundled `storyboard-editor` skill uses the host's existing `app_describe`, `app_skill`, and `app_call` tools. List and inspect projects, stage a new storyboard, or propose revision-checked scene edits. The hosted CLI exposes the same operations as `cadence app describe`, `cadence app skill`, and `cadence app call`.

## Local Checks

```sh
pnpm typecheck
pnpm build
pnpm verify
bun run scripts/check_host_schema.mjs --admission ../../worktrees/agenticos-v2-video-studio-brands/apps/api/src/app-storage.ts --engine ../../worktrees/agenticos-v2-video-studio-brands/apps/api/src/tenant-board/app-storage.ts --records ../../worktrees/agenticos-v2-video-studio-brands/apps/api/src/tenant-board/app-records.ts
pnpm test
cadence app inspect ./app --json
```
