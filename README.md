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

The full editor uses the real timeline, canvas, and inspector. Its bundle
ships with the app-owned editor runtime, not inside the small gallery screen
package. To edit a local composition, use Node 22 and pnpm:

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

## Open the workspace editor

Open a project from the Video Studio Projects gallery as a workspace owner.
The editor opens on the workspace's existing board host and runs in an opaque
sandbox. The board uses the signed-in session to authorize each operation; the
editor never receives the board cookie. The [private runtime](editor/deployment)
serves the bundled editor without a public hostname or editor service secret.

On first open, the editor seeds the composition from the storyboard. Later
opens restore the saved private revision. Editor changes do not overwrite the
original storyboard or change the Chat, MCP, or CLI tools. The workspace
editor does not replace the installed app's MP4 export.

## Local Checks

```sh
pnpm typecheck
pnpm build
pnpm verify
bun run scripts/check_host_schema.mjs --admission ../../worktrees/agenticos-v2-video-studio-brands/apps/api/src/app-storage.ts --engine ../../worktrees/agenticos-v2-video-studio-brands/apps/api/src/tenant-board/app-storage.ts --records ../../worktrees/agenticos-v2-video-studio-brands/apps/api/src/tenant-board/app-records.ts
pnpm test
cadence app inspect ./app --json
```
