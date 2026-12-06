import type { DisplayScope } from "../../bridge/scope";
import { clientFor, notifyWritten } from "../../bridge/services";
import type { StoryboardDraft } from "../../domain/storyboard";
import {
  SYNTHETIC_BRANDS_FALLBACK,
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
}

interface RawListAnswer {
  records?: { id: string; revision: number; profile: unknown }[];
  next_cursor?: string | null;
  truncated?: boolean;
}

function parseRecords<T>(raw: unknown): StoredRecord<T>[] {
  const ans = raw as RawListAnswer | null;
  if (!ans || !Array.isArray(ans.records)) throw new Error("Workspace records could not be read.");
  return ans.records.map((r) => ({
    id: r.id,
    revision: r.revision,
    profile: r.profile as T,
  }));
}

async function listTable<T>(scope: DisplayScope, table: string): Promise<StoredRecord<T>[]> {
  const call = clientFor(scope);
  const records: StoredRecord<T>[] = [];
  const seen = new Set<string>();
  let cursor: string | undefined;
  do {
    const res = await call("records.list", {
      table,
      limit: 100,
      ...(cursor && { cursor }),
      ...(table === "video_projects" && { order_by: { field: "updated_at", direction: "desc" } }),
    });
    records.push(...parseRecords<T>(res));
    const answer = res as RawListAnswer;
    const next = answer.next_cursor;
    if ((next != null && (typeof next !== "string" || !next || seen.has(next))) ||
        (answer.truncated === true && !next)) {
      throw new Error("Workspace records could not be read.");
    }
    cursor = next ?? undefined;
    if (cursor) seen.add(cursor);
  } while (cursor);
  return records;
}

export async function loadWorkspaceData(
  scope: DisplayScope,
  previous?: VideoWorkspaceDataset,
  refresh?: "projects" | "scenes" | "renders",
): Promise<VideoWorkspaceDataset> {
  const [projects, scenes, renders] = await Promise.all([
    previous && refresh && refresh !== "projects" ? previous.projects : listTable<VideoProjectProfile>(scope, "video_projects"),
    previous && refresh && refresh !== "scenes" ? previous.scenes : listTable<VideoSceneProfile>(scope, "video_scenes"),
    previous && refresh && refresh !== "renders" ? previous.renders : listTable<VideoRenderProfile>(scope, "video_renders"),
  ]);
  const activeScenes = previous && refresh && refresh !== "scenes"
    ? previous.scenes
    : scenes.filter((s) => s.profile.archived !== true).sort((a, b) => a.profile.sort_order - b.profile.sort_order);
  return { projects, scenes: activeScenes, renders };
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

export async function createProject(
  scope: DisplayScope,
  input: {
    title: string;
    brandSlug: string;
    aspect: VideoAspect;
    content?: { kind: "template"; template: VideoTemplate } | { kind: "storyboard"; draft: StoryboardDraft };
  },
): Promise<string> {
  const tpl = input.content?.kind === "template" ? input.content.template : undefined;
  const storyboard = input.content?.kind === "storyboard" ? input.content.draft : undefined;
  const scenes: readonly (StoryboardDraft["scenes"][number] &
    Partial<Pick<VideoSceneProfile, "source" | "motion" | "transition" | "art_kind">>)[] =
    storyboard?.scenes ?? tpl?.scenes ?? [];
  const suffix = crypto.randomUUID();
  const projectKey = `vid_${suffix}`;
  const projectProfile: VideoProjectProfile = {
    project_key: projectKey,
    title: input.title.trim(),
    brand_slug: input.brandSlug,
    aspect: input.aspect,
    resolution: resolutionForAspect(input.aspect),
    engine: "Storyboard",
    status: "draft",
    caption_style: "kinetic",
    caption_pos: input.aspect === "9:16" ? "safe" : "lower",
    audio_json: {
      voice_type: tpl ? "Cantonese Warm (zh-HK)" : "No voiceover",
      voice_script: "",
      voice_vol: 85,
      bgm_track: tpl ? "Lo-Fi Espresso Groove (92 BPM)" : "None",
      bgm_vol: 25,
      auto_duck: true,
    },
    est_cost_micros: tpl ? 320000 : 0,
    updated_label: "just now",
  };
  const items = [
    { table: "video_projects", record_id: projectKey, profile: projectProfile },
    ...scenes.map((s, idx) => {
      const sceneKey = `scn_${suffix}_${idx + 1}`;
      const profile: VideoSceneProfile = {
        scene_key: sceneKey,
        project_key: projectKey,
        sort_order: idx + 1,
        title: s.title,
        source: s.source ?? "HyperFrames", // Persisted enum for the provider-neutral Motion Card.
        prompt: s.prompt,
        hook: s.hook,
        caption: s.caption,
        duration_ds: s.duration_ds,
        motion: s.motion ?? "static",
        transition: s.transition ?? "Cut",
        art_kind: s.art_kind ?? "card",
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
        summary: tpl ? `Created ${projectProfile.title} from ${tpl.title}.` : storyboard ? `Imported storyboard for ${projectProfile.title}.` : `Created ${projectProfile.title}.`,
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
    source: seed?.source ?? "HyperFrames",
    prompt: seed?.prompt ?? "",
    hook: seed?.hook ?? "",
    caption: seed?.caption ?? "",
    duration_ds: seed?.duration_ds ?? 40,
    motion: seed?.motion ?? "static",
    transition: seed?.transition ?? "Cut",
    art_kind: seed?.art_kind ?? "kinetic",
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

export function orderProjectScenes(
  scenes: StoredRecord<VideoSceneProfile>[],
  order: string[] | null | undefined,
): StoredRecord<VideoSceneProfile>[] {
  if (!Array.isArray(order) || order.length === 0) return scenes;
  const byId = new Map(scenes.map((scene) => [scene.id, scene]));
  const ordered: StoredRecord<VideoSceneProfile>[] = [];
  for (const id of order) {
    const scene = byId.get(id);
    if (scene) {
      ordered.push(scene);
      byId.delete(id);
    }
  }
  for (const scene of scenes) if (byId.has(scene.id)) ordered.push(scene);
  return ordered;
}

// Match app storage's scene_order_json bound; never save a partial scene order.
export const MAX_SCENE_ORDER_ITEMS = 100;

export function movedSceneIds(
  scenes: StoredRecord<VideoSceneProfile>[],
  sceneId: string,
  targetIndex: number,
): string[] | null {
  if (scenes.length > MAX_SCENE_ORDER_ITEMS) return null;
  const from = scenes.findIndex((scene) => scene.id === sceneId);
  if (from < 0 || !Number.isInteger(targetIndex) || targetIndex < 0 || targetIndex >= scenes.length || from === targetIndex) return null;
  const ids = scenes.map((scene) => scene.id);
  ids.splice(targetIndex, 0, ids.splice(from, 1)[0]);
  return ids;
}


export async function moveSceneOrder(
  scope: DisplayScope,
  project: StoredRecord<VideoProjectProfile>,
  scenes: StoredRecord<VideoSceneProfile>[],
  sceneId: string,
  targetIndex: number,
): Promise<boolean> {
  const ids = movedSceneIds(scenes, sceneId, targetIndex);
  if (!ids) return false;
  await updateProjectRecord(scope, project, { scene_order_json: ids });
  return true;
}
