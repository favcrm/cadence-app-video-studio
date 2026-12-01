# Cadence Video Studio App Development

Preserve the installed app identity `video-studio`. Keep host shell chrome,
shared UI primitives, credential custody, and approval gates in the Cadence host.

## Rules

- Never store binary video/image blobs inside `app-storage/v1`. Store metadata + Workspace Files (`wiki_path`, `sha256`, `size_bytes`) pointers only in `video_scenes` and `video_renders`.
- Store durations as integer deciseconds (`duration_ds`) and costs as integer micro-units (`*_micros`).
- Share Workspace Brand Kits (`global/brands/<slug>/`) via `brands.list` and `brands.show` using the exact same `{ kind: "shared" }` Wiki ACLs as Social Content.
- In read-only `Chat Canvas` (`useCanvasReadOnly()` or `mode="preview"`), hide write controls and honour `screen-route-params.v1` (`id`, `mode`, `status`).
- Every UI string goes through `useLocale().t` and must have matching `en` and `zh-TW` entries in `src/features/video/localeCatalog.ts`.
- Once a migration under `app/storage/` is released, treat it as append-only immutable history and append a new numbered migration instead.
- Rebuild (`pnpm build`) and verify (`pnpm verify`) whenever `src/`, `package.json`, `scripts/`, or lockfiles change, committing regenerated `app/screens/video-studio/` outputs with the change.
- Synthetic data only — never commit credentials, tokens, or real customer assets.
