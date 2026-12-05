export type VideoAspect = "9:16" | "16:9" | "1:1";
export type VideoStatus = "draft" | "rendering" | "ready";
export type CaptionStyle = "kinetic" | "clean" | "minimal" | "off";
export type CaptionPos = "safe" | "lower" | "center";
export type SceneSource = "Seedance 2.5" | "HyperFrames" | "Upload R2";
export type SceneMotion = "zoom" | "pan" | "static";
export type SceneTransition = "Cut" | "Crossfade 0.3s" | "Slide up";
export type SceneArt = "kinetic" | "pour" | "card" | "wave" | "outro";

export interface AudioConfig {
  voice_type: string;
  voice_script: string;
  voice_vol: number;
  bgm_track: string;
  bgm_vol: number;
  auto_duck: boolean;
}

export interface VideoProjectProfile {
  project_key: string;
  title: string;
  brand_slug: string;
  aspect: VideoAspect;
  resolution: string;
  engine: string;
  status: VideoStatus;
  caption_style: CaptionStyle;
  caption_pos: CaptionPos;
  audio_json: AudioConfig;
  est_cost_micros: number;
  updated_label: string;
  archived?: boolean;
  scene_order_json?: string[] | null;
}

export interface VideoSceneProfile {
  scene_key: string;
  project_key: string;
  sort_order: number;
  title: string;
  source: SceneSource;
  prompt: string;
  hook: string;
  caption: string;
  duration_ds: number;
  motion: SceneMotion;
  transition: SceneTransition;
  art_kind: SceneArt;
  job_id: string;
  job_state: "ready" | "rendering" | "failed";
  asset_wiki_path: string | null;
  asset_sha256: string | null;
  video_model?: string | null;
  media_ref?: string | null;
  archived?: boolean;
}

/** Map stored source enum (`Seedance 2.5` | `HyperFrames` | `Upload R2`) to model-agnostic UI labels. */
export function sceneSourceLabel(source: SceneSource, locale: "en" | "zh-TW" = "en"): string {
  if (source === "Seedance 2.5") return locale === "zh-TW" ? "AI 生成影片" : "AI Video";
  if (source === "HyperFrames") return locale === "zh-TW" ? "動態文字卡" : "Motion Card";
  return locale === "zh-TW" ? "已有片段" : "Clip Asset";
}

export function sceneModelLabel(
  scene: Pick<VideoSceneProfile, "source" | "video_model">,
  locale: "en" | "zh-TW" = "en",
): string {
  if (scene.source !== "Seedance 2.5") return sceneSourceLabel(scene.source, locale);
  const explicit = scene.video_model?.trim();
  if (explicit) return explicit;
  return locale === "zh-TW" ? "預設影片模型" : "Default model (auto)";
}

export const MEDIA_ARTIFACT_REF_RE = /^(med_[A-Za-z0-9_-]{1,80})\.([0-9a-f]{64})$/;

export function isMediaArtifactRef(value: string | null | undefined): boolean {
  if (!value) return false;
  return MEDIA_ARTIFACT_REF_RE.test(value.trim());
}

export function isPlayableVideoRef(value: string | null | undefined): boolean {
  if (!value) return false;
  const trimmed = value.trim();
  return /^(https?:\/\/|\/api\/|blob:)/i.test(trimmed);
}

export interface VideoRenderProfile {
  render_key: string;
  project_key: string;
  tier: "ffmpeg" | "hybrid";
  preset: string;
  status: "queued" | "rendering" | "ready" | "failed";
  wiki_path: string;
  sha256: string;
  size_bytes: number;
  cost_micros: number;
  rendered_at: string;
  snapshot_key?: string | null;
}

export interface AuditEventProfile {
  event_key: string;
  project_key: string | null;
  event_kind: "project_created" | "scene_edited" | "render_registered" | "social_handoff";
  actor: string;
  summary: string;
  recorded_at: string;
}

export interface StoredRecord<T> {
  id: string;
  revision: number;
  profile: T;
}

export interface BrandAssetRef {
  name: string;
  path: string;
  mime: string;
  size: number;
  sha256: string;
}

export interface BrandSummary {
  slug: string;
  files: string[];
  asset_count: number;
}

export interface BrandBundle {
  slug: string;
  path: string;
  files: {
    "brand.md"?: string;
    "guardrails.md"?: string;
    "examples.md"?: string;
    "visual.md"?: string;
  };
  assets: BrandAssetRef[];
}

export interface BrandListResult {
  default_slug: string;
  destination_map: Record<string, string>;
  brands: BrandSummary[];
}

export interface BrandShowResult {
  found: boolean;
  slug: string;
  brand: BrandBundle | null;
}

export interface VideoTemplate {
  id: string;
  title: string;
  category: string;
  aspect: VideoAspect;
  duration_ds: number;
  desc: string;
  accent: string;
  scenes: Omit<VideoSceneProfile, "scene_key" | "project_key" | "sort_order" | "job_id" | "job_state" | "asset_wiki_path" | "asset_sha256">[];
}

export interface ComplianceResult {
  ok: boolean;
  protectedMatches: string[];
  forbiddenHits: string[];
  lengthWarnings: string[];
}

export function fmtDeciseconds(ds: number): string {
  const safe = Math.max(0, Math.round(ds));
  const secs = safe / 10;
  const mins = Math.floor(secs / 60);
  const rem = (secs % 60).toFixed(1).padStart(4, "0");
  return `${String(mins).padStart(2, "0")}:${rem}`;
}

export function fmtCostMicros(micros: number): string {
  const usd = Math.max(0, micros) / 1_000_000;
  return `$${usd.toFixed(2)}`;
}

export function resolutionForAspect(aspect: VideoAspect): string {
  if (aspect === "16:9") return "1920x1080";
  if (aspect === "1:1") return "1080x1080";
  return "1080x1920";
}

export function projectTotalDs(scenes: readonly { duration_ds: number }[]): number {
  return scenes.reduce((sum, s) => sum + Math.max(0, s.duration_ds), 0);
}

/** Extract protected hashtags and forbidden terms from guardrails.md text. */
export function evaluateBrandCompliance(
  scenes: readonly Pick<VideoSceneProfile, "title" | "hook" | "caption">[],
  brand: BrandBundle | null,
): ComplianceResult {
  const guardrails = brand?.files["guardrails.md"] ?? "";
  const fullText = scenes.map((s) => `${s.hook}\n${s.caption}`).join("\n");
  const hashtags = [...new Set(guardrails.match(/#[A-Za-z0-9_]+/g) ?? [])];
  const protectedMatches = hashtags.filter((tag) => fullText.includes(tag));

  const forbiddenMatches: string[] = [];
  for (const match of guardrails.matchAll(/(?:never|avoid|forbidden|禁止|不可)[^.\n]*['"`]([^'"`]{2,40})['"`]/gi)) {
    const phrase = match[1]?.trim();
    if (phrase && fullText.toLowerCase().includes(phrase.toLowerCase())) {
      forbiddenMatches.push(phrase);
    }
  }

  const lengthWarnings: string[] = [];
  for (const scene of scenes) {
    if (scene.hook.length > 40) lengthWarnings.push(`${scene.title}: hook > 40 chars`);
    if (scene.caption.length > 90) lengthWarnings.push(`${scene.title}: caption > 90 chars`);
  }

  return {
    ok: forbiddenMatches.length === 0 && lengthWarnings.length === 0,
    protectedMatches,
    forbiddenHits: forbiddenMatches,
    lengthWarnings,
  };
}

export const VIDEO_TEMPLATES: readonly VideoTemplate[] = [
  {
    id: "tpl-product-launch",
    title: "Product Launch Reel",
    category: "AI Video · Motion",
    aspect: "9:16",
    duration_ds: 180,
    desc: "Kinetic hook -> close-up product B-roll -> price/spec callout -> branded CTA end card.",
    accent: "#b45309",
    scenes: [
      { title: "Scene 1 · Hook", source: "HyperFrames", prompt: "Bold editorial kinetic typography over warm espresso mist.", hook: "18H COLD BREW", caption: "18 小時慢萃冷泡，今日正式登場", duration_ds: 35, motion: "zoom", transition: "Crossfade 0.3s", art_kind: "kinetic" },
      { title: "Scene 2 · Pour", source: "Seedance 2.5", prompt: "Slow-motion cold brew poured over clear ice cubes in sunlit HK cafe.", hook: "SINGLE ORIGIN", caption: "零糖原味 · 入口順滑帶柑橘果香", duration_ds: 55, motion: "pan", transition: "Cut", art_kind: "pour" },
      { title: "Scene 3 · Price Card", source: "HyperFrames", prompt: "Clean spec card displaying HK$48 and Causeway Bay pickup.", hook: "HK$48 · LIMITED", caption: "銅鑼灣店限定 HK$48 · 每日限量 60 枝", duration_ds: 50, motion: "zoom", transition: "Slide up", art_kind: "card" },
      { title: "Scene 4 · Brand Outro", source: "HyperFrames", prompt: "Minimal brand end card with protected hashtag.", hook: "@acornroasters", caption: "立即預約門市自取 #AcornColdBrew", duration_ds: 40, motion: "static", transition: "Cut", art_kind: "outro" },
    ],
  },
  {
    id: "tpl-talking-captions",
    title: "Talking-Head + Kinetic Captions",
    category: "FFmpeg + ASR",
    aspect: "9:16",
    duration_ds: 140,
    desc: "Trimmed founder clip with auto-synced zh-HK/EN captions and B-roll cutaway.",
    accent: "#2563eb",
    scenes: [
      { title: "Founder Hook", source: "Upload R2", prompt: "Uploaded 9:16 studio clip trimmed with noise reduction.", hook: "FOUNDER NOTE", caption: "點解我哋堅持用淺焙豆做 Cold Brew？", duration_ds: 50, motion: "zoom", transition: "Cut", art_kind: "wave" },
      { title: "Roastery B-Roll", source: "Seedance 2.5", prompt: "Close-up artisan beans tumbling in roaster drum.", hook: "LIGHT ROAST", caption: "花果香氣保留得更完整，唔會苦澀", duration_ds: 50, motion: "pan", transition: "Crossfade 0.3s", art_kind: "pour" },
      { title: "CTA End Card", source: "HyperFrames", prompt: "Weekend tasting invite end card.", hook: "FREE TASTING", caption: "週末免費試飲 · Comment 「試飲」拎券", duration_ds: 40, motion: "static", transition: "Cut", art_kind: "outro" },
    ],
  },
  {
    id: "tpl-listicle",
    title: "3-Point Feature Listicle",
    category: "AI Video · Motion",
    aspect: "9:16",
    duration_ds: 150,
    desc: "Fast numbered listicle built for Instagram Reels and Meta Ads hooks.",
    accent: "#15803d",
    scenes: [
      { title: "01 · Hook", source: "HyperFrames", prompt: "High-contrast question hook card.", hook: "3 REASONS", caption: "3 個原因，點解你杯冰啡越飲越淡", duration_ds: 35, motion: "zoom", transition: "Cut", art_kind: "kinetic" },
      { title: "02 · Ice Ratio", source: "Seedance 2.5", prompt: "Macro craft ice sphere in espresso.", hook: "01 · CRAFT ICE", caption: "01. 大冰球慢融設計，頭尾濃度一致", duration_ds: 40, motion: "pan", transition: "Slide up", art_kind: "pour" },
      { title: "03 · Extraction", source: "HyperFrames", prompt: "18-hour cold extraction clarity card.", hook: "02 · 18H EXTRACT", caption: "02. 18 小時低溫萃取，酸度減半", duration_ds: 45, motion: "zoom", transition: "Crossfade 0.3s", art_kind: "card" },
      { title: "04 · Offer", source: "HyperFrames", prompt: "Closing bundle offer card.", hook: "2 FOR HK$88", caption: "03. 雙杯套裝優惠 HK$88", duration_ds: 30, motion: "static", transition: "Cut", art_kind: "outro" },
    ],
  },
  {
    id: "tpl-before-after",
    title: "Before / After Square Ad",
    category: "Ads Studio · 1:1",
    aspect: "1:1",
    duration_ds: 120,
    desc: "Square feed creative with split comparison and Ads Studio creative export.",
    accent: "#4f46e5",
    scenes: [
      { title: "Before State", source: "Seedance 2.5", prompt: "Cluttered desk with lukewarm coffee cup.", hook: "BEFORE", caption: "Before: 下晝三點依然冇神？", duration_ds: 40, motion: "pan", transition: "Cut", art_kind: "wave" },
      { title: "After Switch", source: "Seedance 2.5", prompt: "Chilled glass bottle of nitro cold brew.", hook: "AFTER", caption: "After: 一開即飲氮氣冷萃，提神不心悸", duration_ds: 45, motion: "zoom", transition: "Crossfade 0.3s", art_kind: "pour" },
      { title: "Ad CTA", source: "HyperFrames", prompt: "Square CTA card for Meta feed ads.", hook: "15% OFF", caption: "首單試飲 85 折 · Shop Now", duration_ds: 35, motion: "static", transition: "Cut", art_kind: "outro" },
    ],
  },
  {
    id: "tpl-radar-recap",
    title: "Social Radar Trend Recap",
    category: "Motion · 16:9",
    aspect: "16:9",
    duration_ds: 160,
    desc: "Turns a Market Radar trend signal into a 16:9 horizontal explainer.",
    accent: "#0284c7",
    scenes: [
      { title: "Headline Slate", source: "HyperFrames", prompt: "Editorial news slate highlighting HK specialty coffee trend.", hook: "RADAR BRIEF", caption: "本週香港咖啡趨勢：低因冷萃急升 42%", duration_ds: 50, motion: "zoom", transition: "Slide up", art_kind: "kinetic" },
      { title: "Data Visual", source: "HyperFrames", prompt: "Animated comparison bar chart Q3 vs Q4.", hook: "+42% DEMAND", caption: "下午茶時段外賣佔比最高", duration_ds: 60, motion: "pan", transition: "Crossfade 0.3s", art_kind: "card" },
      { title: "Takeaway", source: "HyperFrames", prompt: "Closing brand takeaway card.", hook: "NEW DECAF", caption: "Acorn Roasters 本週同步推出低因配方", duration_ds: 50, motion: "static", transition: "Cut", art_kind: "outro" },
    ],
  },
];

export const SYNTHETIC_BRANDS_FALLBACK: Record<string, BrandBundle> = {
  default: {
    slug: "default",
    path: "global/brands/default",
    files: {
      "brand.md": "# Acorn Roasters (Synthetic Demo)\n- Tone: Warm Hong Kong cafe voice, written zh-HK with natural Cantonese rhythm.\n- CTA: Gentle invitation to visit Causeway Bay.",
      "guardrails.md": "- Preserve exact price HK$48 and protected tag #AcornColdBrew.\n- Never claim 'cures fatigue'.",
      "examples.md": "- 18 小時慢萃冷泡，今日正式登場 #AcornColdBrew\n- 銅鑼灣店限定 HK$48",
      "visual.md": "- Primary Accent: #b45309\n- Surface Dark: #1e293b\n- Watermark: acorn-roasters",
    },
    assets: [],
  },
  "atelier-lumen": {
    slug: "atelier-lumen",
    path: "global/brands/atelier-lumen",
    files: {
      "brand.md": "# Atelier Lumen (Synthetic Demo)\n- Tone: Calm architectural editorial voice (en + zh-TW).",
      "guardrails.md": "- State 'Limited Studio Edition' verbatim. Never claim '100% waterproof'.",
      "examples.md": "- Precision-milled brass meets 2700K warm diffusion.",
      "visual.md": "- Primary Accent: #2563eb\n- Watermark: atelier-lumen",
    },
    assets: [],
  },
};

export const STARTER_SEED: readonly { table: string; record_id: string; profile: unknown }[] = [
  {
    table: "video_projects",
    record_id: "vid_cold_brew_launch",
    profile: {
      project_key: "vid_cold_brew_launch",
      title: "Cold Brew Summer Launch — 9:16 Reel",
      brand_slug: "default",
      aspect: "9:16",
      resolution: "1080x1920",
      engine: "AI Video + Motion Cards",
      status: "ready",
      caption_style: "kinetic",
      caption_pos: "safe",
      audio_json: {
        voice_type: "Cantonese Warm (zh-HK)",
        voice_script: "十八小時慢萃，飲得出既花果回甘。今個夏天，銅鑼灣店每日限量發售。",
        voice_vol: 88,
        bgm_track: "Lo-Fi Espresso Groove (92 BPM)",
        bgm_vol: 28,
        auto_duck: true,
      },
      est_cost_micros: 420000,
      updated_label: "12s ago",
    } satisfies VideoProjectProfile,
  },
  {
    table: "video_projects",
    record_id: "vid_lumen_desk_lamp",
    profile: {
      project_key: "vid_lumen_desk_lamp",
      title: "Lumen Brass Desk Lamp — 1:1 Ad",
      brand_slug: "atelier-lumen",
      aspect: "1:1",
      resolution: "1080x1080",
      engine: "Motion + Captions",
      status: "draft",
      caption_style: "minimal",
      caption_pos: "lower",
      audio_json: {
        voice_type: "English Crisp (en)",
        voice_script: "Precision-milled brass meets warm 2700K architectural diffusion.",
        voice_vol: 82,
        bgm_track: "Minimal Ambient Pulse",
        bgm_vol: 24,
        auto_duck: true,
      },
      est_cost_micros: 350000,
      updated_label: "1d ago",
    } satisfies VideoProjectProfile,
  },
  ...VIDEO_TEMPLATES[0].scenes.map((s, idx) => ({
    table: "video_scenes",
    record_id: `scn_cold_${idx + 1}`,
    profile: {
      scene_key: `scn_cold_${idx + 1}`,
      project_key: "vid_cold_brew_launch",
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
      job_id: `job_cold_${idx + 1}`,
      job_state: "ready",
      asset_wiki_path: null,
      asset_sha256: null,
    } satisfies VideoSceneProfile,
  })),
  ...VIDEO_TEMPLATES[3].scenes.map((s, idx) => ({
    table: "video_scenes",
    record_id: `scn_lumen_${idx + 1}`,
    profile: {
      scene_key: `scn_lumen_${idx + 1}`,
      project_key: "vid_lumen_desk_lamp",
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
      job_id: `job_lumen_${idx + 1}`,
      job_state: "ready",
      asset_wiki_path: null,
      asset_sha256: null,
    } satisfies VideoSceneProfile,
  })),
  {
    table: "video_renders",
    record_id: "rnd_cold_01",
    profile: {
      render_key: "rnd_cold_01",
      project_key: "vid_cold_brew_launch",
      tier: "hybrid",
      preset: "Instagram Reels 9:16 · H.264 MP4",
      status: "ready",
      wiki_path: "global/video-studio/renders/cold-brew-summer-v1.mp4",
      sha256: "9b41e7d2a4f0190c8b2d5f4e6128a77b3c82a0e1d4c5b6a7f8e9d0c1b2a3c4d5",
      size_bytes: 8808038,
      cost_micros: 420000,
      rendered_at: "2026-12-01T08:40:00Z",
    } satisfies VideoRenderProfile,
  },
  {
    table: "audit_events",
    record_id: "evt_seed_01",
    profile: {
      event_key: "evt_seed_01",
      project_key: "vid_cold_brew_launch",
      event_kind: "project_created",
      actor: "owner",
      summary: "Seeded starter Video Studio workspace with Cold Brew Launch & Lumen Ad.",
      recorded_at: "2026-12-01T08:40:00Z",
    } satisfies AuditEventProfile,
  },
];
