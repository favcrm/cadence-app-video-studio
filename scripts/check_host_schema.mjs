import { readFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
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
if (!prepared) throw new Error("prepareAppStorage v2 returned null for video-studio");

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

const tx = (action) => {
  db.exec("BEGIN");
  try {
    const result = action();
    db.exec("COMMIT");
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
    transaction: tx,
    scope,
    namespaceInstallId: scope.installId,
    recordKind: prepared.recordKind,
    call: { operation, args },
    actor: opts.actor === undefined ? owner : opts.actor,
    readerIsOwner: opts.readerIsOwner === undefined ? true : opts.readerIsOwner,
    nowSeconds: 2_000,
    recordWriteSchema: prepared.recordWriteSchema,
  });
}

// Test real v1 -> v2 migration with existing seeded rows before running v2 assertions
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

console.log(
  JSON.stringify(
    {
      ok: true,
      app: "video-studio",
      counts,
      referenceEnforced: true,
      appendOnlyEnforced: true,
      ownerOnlyEnforced: true,
    },
    null,
    2,
  ),
);
