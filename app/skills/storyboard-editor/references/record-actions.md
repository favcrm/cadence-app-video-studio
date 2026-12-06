# Video Studio record actions

Use `app_describe` first. Each JSON block is an `app_call` input in Chat and Workspace MCP. For an MCP write, add `idempotency_key` at the top level, not inside `args`. For the hosted CLI pass `app` and `operation` as positional arguments, only `args` to `--args`, and a stable `--request` for a write. The records are synthetic; use fresh IDs for a new project and keep the same request handle and arguments for an uncertain retry.

## List active projects

```json
{"app":"video-studio","operation":"records.list","args":{"table":"video_projects","filters":[{"field":"archived","op":"eq","value":false}],"sort":{"field":"updated_at","direction":"desc"},"limit":20}}
```

Change `archived` to `true` to list archived projects. Add an `aspect` equality filter to find a format. Follow the returned cursor rather than assuming the first page is complete.

## Stage a new storyboard

Use matching record IDs and profile keys for new projects and scenes. Project keys must match `^[a-z0-9_-]{3,40}$`. Put the project first and include its scenes and a creation event in the same create-only batch. For a blank project omit the scene items. Use landscape `1920x1080`, square `1080x1080`, or portrait `1080x1920` to match `aspect`.

```json
{
  "app": "video-studio",
  "operation": "records.batch",
  "args": {
    "items": [
      {
        "table": "video_projects",
        "record_id": "vid_sample_notebook",
        "profile": {
          "project_key": "vid_sample_notebook", "title": "Notebook launch", "brand_slug": "default",
          "aspect": "9:16", "resolution": "1080x1920", "engine": "Storyboard", "status": "draft",
          "caption_style": "kinetic", "caption_pos": "safe", "archived": false,
          "audio_json": {"voice_type":"No voiceover","voice_script":"","voice_vol":85,"bgm_track":"None","bgm_vol":25,"auto_duck":true},
          "est_cost_micros": 0
        }
      },
      {
        "table": "video_scenes",
        "record_id": "scn_sample_notebook_01",
        "profile": {
          "scene_key": "scn_sample_notebook_01", "project_key": "vid_sample_notebook", "sort_order": 1,
          "title": "Open on a fresh page", "source": "HyperFrames", "art_kind": "card",
          "prompt": "An open notebook on a plain desk", "hook": "Start with a blank page", "caption": "Make room for your next idea.",
          "duration_ds": 40, "motion": "static", "transition": "Cut",
          "job_id": "scene_sample_notebook_01", "job_state": "ready", "archived": false
        }
      },
      {
        "table": "audit_events",
        "record_id": "evt_sample_notebook",
        "profile": {
          "event_key": "evt_sample_notebook", "project_key": "vid_sample_notebook", "event_kind": "project_created",
          "actor": "Storyboard example", "summary": "Created the Notebook launch storyboard.", "recorded_at": "2026-01-08T10:00:00Z"
        }
      }
    ]
  }
}
```

When adapting a creation event, use the actual known requester label and the current timestamp. The historical `source` enum value in the scene example is the storage value for a motion card, not a renderer selection or a job receipt. `job_state: "ready"` here marks a previewable motion card; it does not mean an MP4 exists. Do not invent clip IDs or artifact references.

## Inspect the saved storyboard

Get the project by the actual `record.id` returned by the host. Use its `profile.project_key` to scope scenes, including when these keys differ. Do not fetch every project's scenes and filter client-side.

```json
{"app":"video-studio","operation":"records.show","args":{"table":"video_projects","record_id":"vid_sample_notebook"}}
```

```json
{"app":"video-studio","operation":"records.list","args":{"table":"video_scenes","filters":[{"field":"project_key","op":"eq","value":"vid_sample_notebook"},{"field":"archived","op":"eq","value":false}],"sort":{"field":"sort_order","direction":"asc"},"limit":50}}
```

If `scene_order_json` is present, show the listed active scene record IDs in that order. Ignore missing IDs and append unlisted active scenes in `sort_order`.

## Stage a scene edit

Read the exact scene first and use its current `id` and `revision`. Pass only changed fields in `profile`. Durations are integer deciseconds (`45` is 4.5 seconds). On conflict reread; never substitute a new `expected_revision` into an already-reviewed proposal or silently replace another user's edit.

```json
{"app":"video-studio","operation":"records.show","args":{"table":"video_scenes","record_id":"scn_sample_notebook_01"}}
```

```json
{"app":"video-studio","operation":"records.update","args":{"table":"video_scenes","record_id":"scn_sample_notebook_01","expected_revision":1,"profile":{"caption":"Give your next idea a page.","duration_ds":45}}}
```

To archive or restore, use a revision-checked update of `archived` on the exact scene or project. This is not a delete. To reorder, read all active scenes for that project, then pass their record IDs in `profile.scene_order_json` to one revision-checked update of the `video_projects` record. The `sort_order` field remains the default for unlisted scenes.
