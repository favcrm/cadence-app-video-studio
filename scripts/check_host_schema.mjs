import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseStoryboard } from "../src/domain/storyboard.ts";
import { STARTER_SEED } from "../src/domain/video.ts";

const root = resolve(import.meta.dirname, "..");
const defaultHost = resolve(root, "../../agenticos-v2");

function flagValue(name, fallback) {
  const idx = process.argv.indexOf(name);
  if (idx >= 0 && process.argv[idx + 1]) return resolve(process.argv[idx + 1]);
  return fallback;
}

const admissionPath = flagValue(
  "--admission",
  join(defaultHost, "apps/api/src/app-storage.ts"),
);
const enginePath = flagValue(
  "--engine",
  join(defaultHost, "apps/api/src/tenant-board/app-storage.ts"),
);
const recordsPath = flagValue(
  "--records",
  join(defaultHost, "apps/api/src/tenant-board/app-records.ts"),
);

const hostApiSrc = dirname(admissionPath);
const { runAppCall, runAppSkill } = await import(pathToFileURL(join(hostApiSrc, "tenant-board/app-call.ts")).href);
const { PendingActions } = await import(pathToFileURL(join(hostApiSrc, "tenant-board/assistant-tools.ts")).href);
const { cadenceBundleDigest } = await import(pathToFileURL(join(hostApiSrc, "marketplace-artifact.ts")).href);
const { workspaceMcpAppCallSchema } = await import(
  pathToFileURL(resolve(hostApiSrc, "../../../packages/contracts/src/workspace-mcp.ts")).href
);
const { prepareAppStorage } = await import(pathToFileURL(admissionPath).href);
const { TenantAppStorage } = await import(pathToFileURL(enginePath).href);
const {
  serveAppRecords,
  APP_RECORD_TABLE_STATEMENTS,
  APP_BATCH_RECEIPTS_DDL,
  APP_RECORD_RECEIPTS_DDL,
} = await import(pathToFileURL(recordsPath).href);

const appFiles = {
  "app.md": readFileSync(join(root, "app/app.md"), "utf8"),
  "app-storage.json": readFileSync(join(root, "app/app-storage.json"), "utf8"),
  "storage/001-initial.json": readFileSync(join(root, "app/storage/001-initial.json"), "utf8"),
  "storage/002-agent-video-clips.json": readFileSync(
    join(root, "app/storage/002-agent-video-clips.json"),
    "utf8",
  ),
  "storage/003-editable-export.json": readFileSync(join(root, "app/storage/003-editable-export.json"), "utf8"),
};

const appStorageV1 = JSON.stringify({
  ...JSON.parse(appFiles["app-storage.json"]),
  schema_version: 1,
  compatible_schema_versions: [1],
  migrations: [JSON.parse(appFiles["app-storage.json"]).migrations[0]],
});

const preparedV1 = await prepareAppStorage(
  {
    "app.md": appFiles["app.md"],
    "app-storage.json": appStorageV1,
    "storage/001-initial.json": appFiles["storage/001-initial.json"],
  },
  "video-studio",
);
if (!preparedV1) throw new Error("prepareAppStorage v1 returned null");

const prepared = await prepareAppStorage(appFiles, "video-studio");
if (!prepared) throw new Error("prepareAppStorage v3 returned null for video-studio");

const db = new (await import("bun:sqlite")).Database(":memory:");
for (const ddl of APP_RECORD_TABLE_STATEMENTS) db.exec(ddl);
db.exec(APP_BATCH_RECEIPTS_DDL);
db.exec(APP_RECORD_RECEIPTS_DDL);

const sql = {
  exec(query, ...bindings) {
    const stmt = db.prepare(query);
    if (/^\s*(SELECT|PRAGMA|WITH)/i.test(query)) {
      const rows = stmt.all(...bindings);
      return { toArray: () => rows };
    }
    stmt.run(...bindings);
    return { toArray: () => [] };
  },
};

const tx = (action, preview = false) => {
  db.exec("BEGIN");
  try {
    const result = action();
    db.exec(preview ? "ROLLBACK" : "COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
};

const storage = new TenantAppStorage(sql);
const scope = { installId: "install_video_check", contextId: "default" };
const owner = { id: "owner_1", label: "Owner" };

async function callHost(operation, args, opts = {}) {
  return serveAppRecords({
    sql,
    storage,
    transaction: (action) => tx(action, opts.preview),
    scope,
    namespaceInstallId: scope.installId,
    recordKind: prepared.recordKind,
    call: { operation, args },
    actor: opts.actor === undefined ? owner : opts.actor,
    readerIsOwner: opts.readerIsOwner === undefined ? true : opts.readerIsOwner,
    nowSeconds: 2_000,
    recordWriteSchema: prepared.recordWriteSchema,
    preview: opts.preview ?? false,
  });
}

// Upgrade from v1 without replacing any seeded project or scene.
tx(() => {
  storage.apply(scope.installId, "video-studio", preparedV1, 1_000);
});

const batchRes = await callHost("records.batch", {
  items: STARTER_SEED.map((item) => ({
    table: item.table,
    record_id: item.record_id,
    profile: item.profile,
  })),
});
if (batchRes.status !== 200) {
  throw new Error(`Starter batch on v1 failed: ${batchRes.status} ${JSON.stringify(batchRes.body)}`);
}

tx(() => {
  storage.apply(scope.installId, "video-studio", prepared, 1_500);
});

// Verify new v2 fields (video_model, media_ref, archived) work via records.update
const scenesAfterUpgrade = await callHost("records.list", { table: "video_scenes", limit: 10 });
const firstScene = scenesAfterUpgrade.body.records[0];
const upgradePatch = await callHost("records.update", {
  table: "video_scenes",
  record_id: firstScene.id,
  expected_revision: firstScene.revision,
  profile: {
    ...firstScene.profile,
    video_model: null,
    media_ref: "med_test_clip_01",
    archived: false,
  },
});
if (upgradePatch.status !== 200) {
  throw new Error(`v2 update failed: ${upgradePatch.status} ${JSON.stringify(upgradePatch.body)}`);
}
const projectsAfterUpgrade = await callHost("records.list", { table: "video_projects", limit: 10 });
const orderedProject = projectsAfterUpgrade.body.records.find((project) => project.profile.project_key === firstScene.profile.project_key);
assert.ok(orderedProject);
const orderWrite = await callHost("records.update", {
  table: "video_projects", record_id: orderedProject.id, expected_revision: orderedProject.revision,
  profile: { scene_order_json: [firstScene.id] },
});
assert.equal(orderWrite.status, 200, JSON.stringify(orderWrite.body));
const orderedRead = await callHost("records.show", { table: "video_projects", record_id: orderedProject.id });
assert.deepEqual(orderedRead.body.record.profile.scene_order_json, [firstScene.id]);
const staleOrder = await callHost("records.update", {
  table: "video_projects", record_id: orderedProject.id, expected_revision: orderedProject.revision,
  profile: { scene_order_json: [] },
});
assert.equal(staleOrder.status, 409, JSON.stringify(staleOrder.body));

const snapshotKey = "1".repeat(64);
const projectKey = orderedProject.profile.project_key;
const timestamp = new Date(2_000 * 1_000).toISOString();
for (const actor of [owner, { id: "owner_2", label: "Second owner" }]) {
  const wikiPath = `users/${actor.id}/video-exports/${projectKey}/${snapshotKey}.mp4`;
  const recordId = createHash("sha256").update(wikiPath).digest("hex");
  const exportWrite = await callHost("records.batch", { items: [
    { table: "video_renders", record_id: recordId, profile: {
      render_key: recordId, snapshot_key: snapshotKey, project_key: projectKey,
      tier: "hybrid", preset: "portrait-720p", status: "ready",
      wiki_path: wikiPath, sha256: "2".repeat(64), size_bytes: 1_200, cost_micros: 0, rendered_at: timestamp,
    } },
    { table: "audit_events", record_id: recordId, profile: {
      event_key: recordId, project_key: projectKey, event_kind: "render_registered",
      actor: "owner", summary: "Registered a verified portrait MP4 export.", recorded_at: timestamp,
    } },
  ] }, { actor });
  assert.equal(exportWrite.status, 200, JSON.stringify(exportWrite.body));
  const exportRead = await callHost("records.show", { table: "video_renders", record_id: recordId }, { actor });
  assert.equal(exportRead.body.record.profile.wiki_path, wikiPath);
  assert.equal(exportRead.body.record.profile.snapshot_key, snapshotKey);
}

// 2. Verify list counts per table
const counts = {};
for (const table of ["video_projects", "video_scenes", "video_renders", "audit_events"]) {
  const res = await callHost("records.list", { table, limit: 50 });
  if (res.status !== 200) throw new Error(`List ${table} failed: ${res.status}`);
  counts[table] = res.body.records.length;
}
if (counts.video_projects < 2 || counts.video_scenes < 4 || counts.video_renders < 1 || counts.audit_events < 1) {
  throw new Error(`Unexpected seeded counts: ${JSON.stringify(counts)}`);
}

// 3. Verify reference enforcement on video_scenes
const badScene = await callHost("records.create", {
  table: "video_scenes",
  record_id: "scn_orphan",
  profile: {
    scene_key: "scn_orphan",
    project_key: "nonexistent_proj",
    sort_order: 1,
    title: "Orphan",
    source: "HyperFrames",
    prompt: "Test",
    hook: "TEST",
    caption: "Test",
    duration_ds: 30,
    motion: "zoom",
    transition: "Cut",
    art_kind: "kinetic",
    job_id: "hf_orphan",
    job_state: "ready",
    asset_wiki_path: null,
    asset_sha256: null,
  },
});
if (badScene.status === 200) {
  throw new Error("Expected reference constraint refusal for missing project_key");
}

// 4. Verify append-only enforcement on audit_events
const badAuditUpdate = await callHost("records.update", {
  table: "audit_events",
  record_id: "evt_seed_01",
  expected_revision: 1,
  profile: { summary: "Tampered" },
});
if (badAuditUpdate.status === 200) {
  throw new Error("Expected append_only refusal on audit_events update");
}

// 5. Verify member read refusal on owner-only tables
const memberRead = await callHost(
  "records.list",
  { table: "video_projects", limit: 10 },
  { readerIsOwner: false },
);
if (memberRead.status !== 403) {
  throw new Error(`Expected 403 for member read, got ${memberRead.status}`);
}

// Exercise the same payloads that the installed skill serves, not hand-maintained copies.
const bundleRoot = join(root, "app");
const manifest = JSON.parse(readFileSync(join(bundleRoot, "screens/video-studio/screens.json"), "utf8"));
const files = Object.fromEntries(
  readdirSync(bundleRoot, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const path = join(entry.parentPath, entry.name);
      return [path.slice(bundleRoot.length + 1), readFileSync(path, "utf8")];
    }),
);
const digest = await cadenceBundleDigest(files);
const app = "video-studio";
const installation = { name: app, installId: scope.installId, digest, title: "Video Studio", approved: true };
const deps = {
  authorize: async () => {},
  role: async () => "owner",
  assets: {
    get: async (key) => {
      const text =
        key === `bundles/${digest.slice(7)}.json` ? JSON.stringify({ files })
          : key.endsWith("/screens.json") ? files["screens/video-studio/screens.json"]
          : undefined;
      return text === undefined ? null : { text: async () => text };
    },
  },
  store: () => ({
    readAppInstallations: async () => [installation],
    tableAccessForAssistant: async () => "owner_only",
    previewVersionedAppRecordsForAssistant: ({ operation, args }) => callHost(operation, args, { preview: true }),
    readAppRecordsForAssistant: ({ operation, args, reader }) => callHost(operation, args, { readerIsOwner: reader === "owner" }),
  }),
};
const ticketSkill = await runAppSkill(deps, { app, skill: "ticket-storyboard" });
assert.equal(ticketSkill.source, "app_skill", JSON.stringify(ticketSkill));
const ticketFormat = ticketSkill.files.find((file) => file.path === "references/storyboard-format.md");
assert.ok(ticketFormat, "Installed ticket skill publishes its storyboard format");
const ticketExample = ticketFormat.text.match(/^```json\n[\s\S]*?\n```$/m)?.[0];
assert.ok(ticketExample && parseStoryboard(ticketExample).ok, "The hosted skill example imports in Studio");

const skill = await runAppSkill(deps, { app, skill: "storyboard-editor" });
assert.equal(skill.source, "app_skill", JSON.stringify(skill));
const reference = skill.files.find((file) => file.path === "references/record-actions.md");
assert.ok(reference, "Installed skill must return its record action examples");
const calls = [...reference.text.matchAll(/^```json\n([\s\S]*?)\n```$/gm)].map((matched) =>
  workspaceMcpAppCallSchema.parse(JSON.parse(matched[1])),
);
const [listProjects, createStoryboard, showProject, listScenes, showScene, editScene] = calls;
assert.equal(calls.length, 6);
async function runExample(call, opts) {
  assert.equal(call.app, "video-studio");
  assert.ok(manifest.operations.includes(call.operation), `${call.operation} is not declared by the bundle`);
  return callHost(call.operation, call.args, opts);
}

const pending = new Map();
const actions = new PendingActions({
  get: async (key) => pending.get(key),
  put: async (key, value) => pending.set(key, value),
});
const inChat = await runAppCall({ ...deps, actions }, createStoryboard);
assert.equal(inChat.body?.staged, true, JSON.stringify(inChat));
for (const via of ["mcp", "cli"]) {
  const remote = await runAppCall({
    ...deps,
    origin: { via, kind: "agent", label: "Example assistant" },
    stageRemote: async (draft) => {
      assert.equal(draft.operation, createStoryboard.operation);
      assert.equal(draft.ownerOnly, true);
      return { ok: true, id: "a".repeat(32), outcome: "pending", replayed: false };
    },
  }, createStoryboard);
  assert.equal(remote.body?.status, "pending", JSON.stringify(remote));
}
const hiddenProject = await runAppCall(deps, showProject);
assert.equal(hiddenProject.code, "not_found", "staging must not write the project");
const created = await runExample(createStoryboard);
assert.equal(created.status, 200, JSON.stringify(created.body));
const listed = await runAppCall(deps, listProjects);
assert.ok(listed.body.records.some((row) => row.id === showProject.args.record_id));
const project = await runExample(showProject);
assert.equal(project.body.record.profile.title, "Notebook launch");
const scenes = await runExample(listScenes);
assert.deepEqual(
  scenes.body.records.map((row) => row.id),
  [showScene.args.record_id],
  "the storyboard must not include another project's scenes",
);
const initialScene = await runExample(showScene);
assert.equal(initialScene.body.record.revision, editScene.args.expected_revision);
const updated = await runExample(editScene);
assert.equal(updated.status, 200, JSON.stringify(updated.body));
const stale = await runExample(editScene);
assert.equal(stale.status, 409, JSON.stringify(stale.body));
const edited = await runExample(showScene);
assert.equal(edited.body.record.profile.caption, editScene.args.profile.caption);
assert.equal(edited.body.record.profile.duration_ds, editScene.args.profile.duration_ds);
assert.equal(edited.body.record.profile.hook, initialScene.body.record.profile.hook);
assert.equal((await runExample(showScene, { readerIsOwner: false })).status, 403);

const blank = structuredClone(createStoryboard);
blank.args.items = blank.args.items.filter((item) => item.table !== "video_scenes");
for (const item of blank.args.items) {
  item.record_id += "_blank";
  item.profile.project_key += "_blank";
  if (item.table === "audit_events") item.profile.event_key = item.record_id;
}
const newBlank = await runExample(blank);
assert.equal(newBlank.status, 200, JSON.stringify(newBlank.body));
const blankScenes = await runExample({
  ...listScenes,
  args: {
    ...listScenes.args,
    filters: [{ field: "project_key", op: "eq", value: blank.args.items[0].profile.project_key }],
  },
});
assert.equal(blankScenes.status, 200);
assert.deepEqual(blankScenes.body.records, []);

console.log(
  JSON.stringify(
    {
      ok: true,
      app: "video-studio",
      counts,
      referenceEnforced: true,
      appendOnlyEnforced: true,
      ownerOnlyEnforced: true,
      sharedStoryboardExamplesVerified: true,
      sharedAppDispatchStagingVerified: true,
    },
    null,
    2,
  ),
);
