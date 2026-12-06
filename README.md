# Cadence Video Studio App (`video-studio`)

AI-first Storyboard & Scene Video Editor for Cadence workspaces (`AOS-847`).

## Capabilities
- **Projects gallery:** Video Studio opens to Projects. Portrait-first cards show project formats without cropping other aspect ratios. Open an exact project, continue a recent draft, choose a template, or start with a blank timeline.
- **Ticket storyboards:** The assigned agent leaves one editable storyboard on the existing ticket using the bundled `ticket-storyboard` skill. In Projects, use **Import storyboard**, paste the ticket result, and create a private draft. The import copies editable scene text and timing; it does not generate or attach footage.
- **Storyboard & Scene Editor (`Studio` / `Projects` / `Templates` / `Brand`):** Build multi-scene `9:16`, `16:9`, and `1:1` video projects backed by `app-storage/v1` (`video_projects`, `video_scenes`, `video_renders`, `audit_events`).
- **Shared Brand Kits:** Reads `global/brands/<slug>/` (`brand.md`, `guardrails.md`, `examples.md`, `visual.md`, `assets/*`, `_map.json`) via the shared `brands.list` / `brands.show` screen verbs and checks scene copy against brand guardrails.
- **Chat Canvas (`canvas_open`):** Declares `project` and `library` views so agents can open live preview and quick inline hook/caption/duration edits beside Home Chat.
- **Agent Chat UI, MCP, and CLI:** The bundled `storyboard-editor` skill uses the host's existing `app_describe`, `app_skill`, and `app_call` tools. List and inspect projects, stage a new storyboard, or propose revision-checked scene edits. The hosted CLI exposes the same operations as `cadence app describe`, `cadence app skill`, and `cadence app call`.

## Run the video editor locally

The separate editor uses the real timeline, canvas, and inspector. It does not
ship inside the Cadence screen bundle. Start it with Node 22 and pnpm:

```sh
cd editor
pnpm install --frozen-lockfile --ignore-scripts
pnpm build
pnpm start /path/to/project
```

Open the URL printed by the command. Use a project directory with an `index.html`
composition and locally available assets. Edits save to that directory and
remain editable after restart. Make a copy before editing an original.

The local editor binds to loopback. Use it only as a trusted local operator;
do not proxy the local mode onto the network. The upstream editor and server
are reused under Apache-2.0. The editor serves the original license at
`/third-party-license`.

## Run the workspace editor

Build as above. Run `pnpm start:hosted` with the exact `BOARD_ORIGIN` and a
different `EDITOR_ORIGIN`. Set `EDITOR_SERVICE_SECRET` to the secret provisioned
as `VIDEO_EDITOR_SERVICE_TOKEN` on that board. A trusted HTTPS ingress must
preserve the editor host when forwarding to `127.0.0.1:$PORT` (default `34891`).
Do not expose the local mode or the browser editing cache as file storage.

The workspace owner launches through
`/api/apps/<install_id>/editor/<project_record_id>` on the board. The link
opens only the selected project. On first open, copy and timing are seeded
from the storyboard; later opens restore the saved private revision. The
original storyboard and its Chat, MCP, and CLI contracts are unchanged.
The workspace editor does not replace the installed app's MP4 export.

## Local Checks

```sh
pnpm typecheck
pnpm build
pnpm verify
bun run scripts/check_host_schema.mjs --admission ../../worktrees/agenticos-v2-video-studio-brands/apps/api/src/app-storage.ts --engine ../../worktrees/agenticos-v2-video-studio-brands/apps/api/src/tenant-board/app-storage.ts --records ../../worktrees/agenticos-v2-video-studio-brands/apps/api/src/tenant-board/app-records.ts
pnpm test
cadence app inspect ./app --json
```
