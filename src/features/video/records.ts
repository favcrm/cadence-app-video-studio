import type { DisplayScope } from "../../bridge/scope";
import { clientFor, notifyWritten } from "../../bridge/services";
import {
  STARTER_SEED,
  SYNTHETIC_BRANDS_FALLBACK,
  VIDEO_TEMPLATES,
  resolutionForAspect,
  type AuditEventProfile,
  type BrandListResult,
  type BrandShowResult,
  type StoredRecord,
  type VideoAspect,
  type VideoProjectProfile,
  type VideoRenderProfile,
  type VideoSceneProfile,
  type VideoTemplate,
} from "../../domain/video";

export interface VideoWorkspaceDataset {
  projects: StoredRecord<VideoProjectProfile>[];
  scenes: StoredRecord<VideoSceneProfile>[];
  renders: StoredRecord<VideoRenderProfile>[];
  auditEvents: StoredRecord<AuditEventProfile>[];
}

interface RawListAnswer {
  records?: { id: string; revision: number; profile: unknown }[];
}

function parseRecords<T>(raw: unknown): StoredRecord<T>[] {
  const ans = raw as RawListAnswer | null;
  if (!ans || !Array.isArray(ans.records)) return [];
  return ans.records.map((r) => ({
    id: r.id,
    revision: r.revision,
    profile: r.profile as T,
  }));
}

async function listTable<T>(scope: DisplayScope, table: string): Promise<StoredRecord<T>[]> {
  const call = clientFor(scope);
  const res = await call("records.list", { table, limit: 100 });
  return parseRecords<T>(res);
}

export async function loadWorkspaceData(scope: DisplayScope): Promise<VideoWorkspaceDataset> {
  const [projects, scenes, renders, auditEvents] = await Promise.all([
    listTable<VideoProjectProfile>(scope, "video_projects"),
    listTable<VideoSceneProfile>(scope, "video_scenes"),
    listTable<VideoRenderProfile>(scope, "video_renders"),
    listTable<AuditEventProfile>(scope, "audit_events"),
  ]);
  const activeScenes = scenes.filter((s) => s.profile.archived !== true);
  activeScenes.sort((a, b) => a.profile.sort_order - b.profile.sort_order);
  return {
    projects,
    scenes: activeScenes,
    renders,
    auditEvents: [...auditEvents].reverse(),
  };
}

export async function loadBrandCatalog(
  scope: DisplayScope,
  actions: readonly string[],
): Promise<{ list: BrandListResult; fallback: boolean }> {
  if (!actions.includes("brands.list")) {
    return {
      fallback: true,
      list: {
        default_slug: "default",
        destination_map: {},
        brands: Object.values(SYNTHETIC_BRANDS_FALLBACK).map((b) => ({
          slug: b.slug,
          files: Object.keys(b.files),
          asset_count: b.assets.length,
        })),
      },
    };
  }
  try {
    const res = (await clientFor(scope)("brands.list", {})) as BrandListResult;
    if (res && Array.isArray(res.brands)) return { list: res, fallback: false };
  } catch {
    // Graceful fallback if host does not yet serve shared brands.list
  }
  return {
    fallback: true,
    list: {
      default_slug: "default",
      destination_map: {},
      brands: Object.values(SYNTHETIC_BRANDS_FALLBACK).map((b) => ({
        slug: b.slug,
        files: Object.keys(b.files),
        asset_count: b.assets.length,
      })),
    },
  };
}

export async function loadBrandBundle(
  scope: DisplayScope,
  actions: readonly string[],
  slug: string,
): Promise<{ result: BrandShowResult; fallback: boolean }> {
  if (actions.includes("brands.show")) {
    try {
      const res = (await clientFor(scope)("brands.show", { slug })) as BrandShowResult;
      if (res && typeof res.found === "boolean") return { result: res, fallback: false };
    } catch {
      // Fallback below
    }
  }
  const fb = SYNTHETIC_BRANDS_FALLBACK[slug] ?? SYNTHETIC_BRANDS_FALLBACK.default;
  return {
    fallback: true,
    result: { found: Boolean(fb), slug: fb.slug, brand: fb },
  };
}

export async function seedStarterWorkspace(scope: DisplayScope): Promise<void> {
  await clientFor(scope)("records.batch", {
    items: STARTER_SEED.map((item) => ({
      table: item.table,
      record_id: item.record_id,
      profile: item.profile,
    })),
  });
  notifyWritten();
}

export async function updateSceneRecord(
  scope: DisplayScope,
  record: StoredRecord<VideoSceneProfile>,
  patch: Partial<VideoSceneProfile>,
): Promise<void> {
  await clientFor(scope)("records.update", {
    table: "video_scenes",
    record_id: record.id,
    expected_revision: record.revision,
    profile: { ...record.profile, ...patch },
  });
  notifyWritten();
}

export async function updateProjectRecord(
  scope: DisplayScope,
  record: StoredRecord<VideoProjectProfile>,
  patch: Partial<VideoProjectProfile>,
): Promise<void> {
  await clientFor(scope)("records.update", {
    table: "video_projects",
    record_id: record.id,
    expected_revision: record.revision,
    profile: { ...record.profile, ...patch },
  });
  notifyWritten();
}

export async function createProjectFromTemplate(
  scope: DisplayScope,
  input: {
    title: string;
    brandSlug: string;
    aspect: VideoAspect;
    template?: VideoTemplate;
  },
): Promise<string> {
  const tpl = input.template ?? VIDEO_TEMPLATES[0];
  const suffix = Date.now().toString(36).slice(-6);
  const projectKey = `vid_${suffix}`;
  const projectProfile: VideoProjectProfile = {
    project_key: projectKey,
    title: input.title.trim() || tpl.title,
    brand_slug: input.brandSlug,
    aspect: input.aspect,
    resolution: resolutionForAspect(input.aspect),
    engine: tpl.category,
    status: "draft",
    caption_style: "kinetic",
    caption_pos: input.aspect === "9:16" ? "safe" : "lower",
    audio_json: {
      voice_type: "Cantonese Warm (zh-HK)",
      voice_script: "",
      voice_vol: 85,
      bgm_track: "Lo-Fi Espresso Groove (92 BPM)",
      bgm_vol: 25,
      auto_duck: true,
    },
    est_cost_micros: 320000,
    updated_label: "just now",
  };
  const items = [
    { table: "video_projects", record_id: projectKey, profile: projectProfile },
    ...tpl.scenes.map((s, idx) => {
      const sceneKey = `scn_${suffix}_${idx + 1}`;
      const profile: VideoSceneProfile = {
        scene_key: sceneKey,
        project_key: projectKey,
        sort_order: idx + 1,
        title: s.title,
        source: s.source,
        prompt: s.prompt,
        hook: s.hook,
        caption: s.caption,
        duration_ds: s.duration_ds,
        motion: s.motion,
        transition: s.transition,
        art_kind: s.art_kind,
        job_id: `job_${suffix}_${idx + 1}`,
        job_state: "ready",
        asset_wiki_path: null,
        asset_sha256: null,
      };
      return { table: "video_scenes", record_id: sceneKey, profile };
    }),
    {
      table: "audit_events",
      record_id: `evt_${suffix}`,
      profile: {
        event_key: `evt_${suffix}`,
        project_key: projectKey,
        event_kind: "project_created",
        actor: "owner",
        summary: `Created ${projectProfile.title} from ${tpl.title}.`,
        recorded_at: new Date().toISOString().slice(0, 19) + "Z",
      } satisfies AuditEventProfile,
    },
  ];
  await clientFor(scope)("records.batch", { items });
  notifyWritten();
  return projectKey;
}

export async function addSceneToProject(
  scope: DisplayScope,
  projectKey: string,
  nextOrder: number,
  seed?: Partial<VideoSceneProfile>,
): Promise<string> {
  const suffix = `${Date.now().toString(36).slice(-5)}${Math.random().toString(36).slice(2, 4)}`;
  const sceneKey = `scn_${suffix}`;
  const profile: VideoSceneProfile = {
    scene_key: sceneKey,
    project_key: projectKey,
    sort_order: nextOrder,
    title: seed?.title ?? `Scene ${nextOrder} · Clip`,
    source: seed?.source ?? "Seedance 2.5",
    prompt: seed?.prompt ?? "Close-up product lifestyle shot matching workspace Brand Kit palette.",
    hook: seed?.hook ?? `SCENE ${nextOrder}`,
    caption: seed?.caption ?? "立即了解更多 · 門市限定",
    duration_ds: seed?.duration_ds ?? 40,
    motion: seed?.motion ?? "zoom",
    transition: seed?.transition ?? "Crossfade 0.3s",
    art_kind: seed?.art_kind ?? "pour",
    job_id: `job_${suffix}`,
    job_state: "ready",
    asset_wiki_path: null,
    asset_sha256: null,
    video_model: seed?.video_model ?? null,
    media_ref: seed?.media_ref ?? null,
    archived: false,
  };
  await clientFor(scope)("records.create", {
    table: "video_scenes",
    record_id: sceneKey,
    profile,
  });
  notifyWritten();
  return sceneKey;
}

export async function duplicateSceneRecord(
  scope: DisplayScope,
  source: StoredRecord<VideoSceneProfile>,
  nextOrder: number,
): Promise<string> {
  return addSceneToProject(scope, source.profile.project_key, nextOrder, {
    title: `${source.profile.title} (Copy)`,
    source: source.profile.source,
    prompt: source.profile.prompt,
    hook: source.profile.hook,
    caption: source.profile.caption,
    duration_ds: source.profile.duration_ds,
    motion: source.profile.motion,
    transition: source.profile.transition,
    art_kind: source.profile.art_kind,
    video_model: source.profile.video_model ?? null,
    media_ref: source.profile.media_ref ?? null,
  });
}

export async function archiveSceneRecord(
  scope: DisplayScope,
  record: StoredRecord<VideoSceneProfile>,
): Promise<void> {
  await updateSceneRecord(scope, record, { archived: true });
}

export async function setProjectArchived(
  scope: DisplayScope,
  record: StoredRecord<VideoProjectProfile>,
  archived: boolean,
): Promise<void> {
  await updateProjectRecord(scope, record, { archived });
}

export async function swapSceneOrder(
  scope: DisplayScope,
  a: StoredRecord<VideoSceneProfile>,
  b: StoredRecord<VideoSceneProfile>,
): Promise<void> {
  const call = clientFor(scope);
  await call("records.update", {
    table: "video_scenes",
    record_id: a.id,
    expected_revision: a.revision,
    profile: { ...a.profile, sort_order: b.profile.sort_order },
  });
  await call("records.update", {
    table: "video_scenes",
    record_id: b.id,
    expected_revision: b.revision,
    profile: { ...b.profile, sort_order: a.profile.sort_order },
  });
  notifyWritten();
}
