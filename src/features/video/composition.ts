import {
  BufferTarget, EncodedPacket, EncodedVideoPacketSource, Mp4OutputFormat, Output,
} from "mediabunny";
import { isMediaArtifactRef, type CaptionPos, type CaptionStyle, type SceneMotion, type StoredRecord, type VideoProjectProfile, type VideoSceneProfile } from "../../domain/video";
import { openRenderTimeline, type RenderTimeline } from "./renderTimeline";

export const COMPOSITION_FPS = 30;
export const COMPOSITION_WIDTH = 720;
export const COMPOSITION_HEIGHT = 1280;
export const MAX_RENDER_BYTES = 15 * 1024 * 1024;
const MAX_CLIP_BYTES = 32 * 1024 * 1024;
const MAX_INPUT_BYTES = 64 * 1024 * 1024;
const MAX_FRAMES = 60 * COMPOSITION_FPS;
const BITRATE = 1_500_000;

type Scene = Readonly<{
  id: string; revision: number; startFrame: number; frames: number;
  hook: string; caption: string; motion: SceneMotion; art: "card" | "kinetic";
  mediaRef: string | null;
}>;
export type Composition = Readonly<{
  key: string; projectId: string; projectRevision: number; fps: 30; totalFrames: number;
  brand: string; captionStyle: CaptionStyle; captionPosition: CaptionPos;
  scenes: readonly Scene[];
}>;

/** Capture saved records in the order provided; never keep mutable record profiles. */
export function createComposition(project: StoredRecord<VideoProjectProfile>, orderedScenes: readonly StoredRecord<VideoSceneProfile>[]): Composition {
  const p = project.profile;
  if (p.aspect !== "9:16") throw new Error("Export supports portrait 9:16 projects only.");
  if (!orderedScenes.length) throw new Error("Add at least one scene before exporting.");
  const audio = p.audio_json;
  if (audio.voice_script.trim() || (audio.bgm_track.trim() && audio.bgm_track.trim().toLowerCase() !== "none")) {
    throw new Error("Voiceover and background music are not supported by this export. Remove them before exporting.");
  }
  let totalFrames = 0;
  const seen = new Set<string>();
  const scenes = orderedScenes.map(({ id, revision, profile: s }): Scene => {
    if (seen.has(id) || s.project_key !== p.project_key || s.archived) throw new Error("The saved scene order is invalid.");
    seen.add(id);
    if (!Number.isSafeInteger(s.duration_ds) || s.duration_ds <= 0) throw new Error(`Scene “${s.title}” has an invalid duration.`);
    if (s.transition !== "Cut") throw new Error(`Scene “${s.title}” uses an unsupported transition. Choose Cut.`);
    if (s.hook.length > 240 || s.caption.length > 240) throw new Error(`Scene “${s.title}” has text longer than the 240-character export limit.`);
    if (!["static", "zoom", "pan"].includes(s.motion)) throw new Error(`Scene “${s.title}” uses unsupported motion.`);
    const ref = s.media_ref?.trim() || null;
    if (ref && !isMediaArtifactRef(ref)) throw new Error(`Scene “${s.title}” needs an approved media reference.`);
    if (!ref && (s.source !== "HyperFrames" || s.asset_wiki_path)) throw new Error(`Scene “${s.title}” needs an approved media clip.`);
    if (!ref && s.art_kind !== "card" && s.art_kind !== "kinetic") throw new Error(`Scene “${s.title}” uses unsupported artwork.`);
    const frames = s.duration_ds * (COMPOSITION_FPS / 10);
    const result = Object.freeze({ id, revision, startFrame: totalFrames, frames, hook: s.hook, caption: s.caption, motion: s.motion, art: s.art_kind === "kinetic" ? "kinetic" as const : "card" as const, mediaRef: ref });
    totalFrames += frames;
    return result;
  });
  if (totalFrames > MAX_FRAMES) throw new Error("Export is limited to 60 seconds.");
  // The renderer changed: keep earlier MP4s downloadable without treating them as the current edit.
  const key = JSON.stringify(["portrait-v3", project.id, project.revision, scenes.map(s => [s.id, s.revision])]);
  return Object.freeze({ key, projectId: project.id, projectRevision: project.revision, fps: COMPOSITION_FPS, totalFrames, brand: p.brand_slug, captionStyle: p.caption_style, captionPosition: p.caption_pos, scenes: Object.freeze(scenes) });
}

export interface CompositionImage {
  width: number;
  height: number;
  draw: (ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number) => void;
}

const graphemes = typeof Intl.Segmenter === "function"
  ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
  : null;

function lines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] | null {
  const result: string[] = [];
  for (const paragraph of text.split(/\r\n?|\n/u)) {
    let line = "";
    for (const [chunk] of paragraph.matchAll(/\s*\S+/gu)) {
      if (line) {
        const next = line + chunk;
        if (ctx.measureText(next).width <= maxWidth) {
          line = next;
          continue;
        }
        result.push(line);
        line = "";
      }
      const word = chunk.trimStart();
      if (ctx.measureText(word).width <= maxWidth) {
        line = word;
        continue;
      }
      // Unspaced text and genuinely overlong words can break only between graphemes.
      if (!graphemes) return null;
      for (const { segment } of graphemes.segment(word)) {
        const next = line + segment;
        if (ctx.measureText(next).width <= maxWidth) {
          line = next;
        } else {
          if (!line || ctx.measureText(segment).width > maxWidth) return null;
          result.push(line);
          line = segment;
        }
      }
    }
    result.push(line);
  }
  return result;
}

function fitText(ctx: CanvasRenderingContext2D, text: string, width: number, height: number, initialSize: number, bold: boolean): { textLines: string[]; lineHeight: number } {
  for (let size = initialSize; size >= 16; size -= 2) {
    ctx.font = `${bold ? "bold " : ""}${size}px sans-serif`;
    const textLines = lines(ctx, text, width);
    const lineHeight = size * 1.25;
    if (textLines && textLines.length * lineHeight <= height) return { textLines, lineHeight };
  }
  throw new Error("Scene text has too many lines to fit the portrait frame.");
}

/** Paint a single frame in the same logical coordinate system for preview and export. */
export function drawCompositionFrame(ctx: CanvasRenderingContext2D, composition: Composition, sceneIndex: number, sceneFrame: number, image?: CompositionImage): void {
  const scene = composition.scenes[sceneIndex]!;
  if (scene.mediaRef && !image) throw new Error("The approved clip frame is unavailable.");
  const progress = sceneFrame / scene.frames;
  ctx.save();
  try {
    ctx.scale(ctx.canvas.width / COMPOSITION_WIDTH, ctx.canvas.height / COMPOSITION_HEIGHT);
    ctx.fillStyle = "#111419"; ctx.fillRect(0, 0, 720, 1280);
    ctx.save();
    try {
    ctx.beginPath(); ctx.rect(0, 0, 720, 1280); ctx.clip();
    const scale = scene.motion === "zoom" ? 1 + 0.12 * progress : scene.motion === "pan" ? 1.09 : 1;
    ctx.translate(360 + (scene.motion === "pan" ? (-0.04 + 0.08 * progress) * 720 : 0), 640); ctx.scale(scale, scale); ctx.translate(-360, -640);
    if (image) {
      const fit = Math.max(720 / image.width, 1280 / image.height);
      const w = image.width * fit, h = image.height * fit;
      image.draw(ctx, (720 - w) / 2, (1280 - h) / 2, w, h);
    } else {
      const gradient = ctx.createLinearGradient(0, 0, 720, 1280);
      gradient.addColorStop(0, "#161a22"); gradient.addColorStop(1, "#354356");
      ctx.fillStyle = gradient; ctx.fillRect(0, 0, 720, 1280);
      if (scene.art === "card") { ctx.fillStyle = "#202a38"; ctx.fillRect(55, 410, 610, 360); ctx.strokeStyle = "#657184"; ctx.strokeRect(55, 410, 610, 360); }
      ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      const hook = fitText(ctx, scene.hook, 530, 310, 54, true);
      hook.textLines.forEach((line, i) => ctx.fillText(line, 360, 640 + (i - (hook.textLines.length - 1) / 2) * hook.lineHeight));
    }
    } finally { ctx.restore(); }
    if (composition.captionStyle !== "off" && scene.caption) {
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      const caption = fitText(ctx, scene.caption, 560, 240, 40, true);
      const height = caption.textLines.length * caption.lineHeight + 36;
      const center = composition.captionPosition === "center" ? 640 : composition.captionPosition === "lower" ? 1100 : 1010;
      if (composition.captionStyle !== "minimal") {
        ctx.fillStyle = composition.captionStyle === "clean" ? "rgba(255,255,255,0.94)" : "rgba(13,17,23,0.84)";
        const width = Math.min(600, Math.max(...caption.textLines.map(line => ctx.measureText(line).width)) + 40);
        ctx.beginPath(); ctx.roundRect(360 - width / 2, center - height / 2, width, height, 16); ctx.fill();
      } else {
        ctx.shadowColor = "rgba(0,0,0,0.9)";
        ctx.shadowBlur = 20;
        ctx.shadowOffsetY = 3;
      }
      ctx.fillStyle = composition.captionStyle === "clean" ? "#111827" : "white";
      caption.textLines.forEach((line, i) => ctx.fillText(line, 360, center + (i - (caption.textLines.length - 1) / 2) * caption.lineHeight));
    }
  } finally { ctx.restore(); }
}

export type CompositionMediaResolver = (mediaRef: string) => Promise<Blob | null>;
interface VideoInput { video: HTMLVideoElement; url: string; image?: CompositionImage }
export interface RenderOptions { signal?: AbortSignal; onProgress?: (completedFrames: number, totalFrames: number) => void; }

function waitForVideo(video: HTMLVideoElement, event: "loadeddata" | "seeked", signal?: AbortSignal): Promise<void> {
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const finish = (error?: unknown) => {
      clearTimeout(timer);
      video.removeEventListener(event, ready);
      video.removeEventListener("error", fail);
      signal?.removeEventListener("abort", abort);
      if (error) reject(error);
      else resolve();
    };
    const ready = () => finish();
    const fail = () => finish(new Error("An approved media clip cannot be decoded."));
    const abort = () => finish(signal?.reason ?? new Error("Export cancelled."));
    const timer = setTimeout(fail, 10_000);
    video.addEventListener(event, ready, { once: true });
    video.addEventListener("error", fail, { once: true });
    signal?.addEventListener("abort", abort, { once: true });
  });
}

/** Encode exactly one frame per tick. The caller supplies approved bytes, never URLs. */
export async function renderComposition(composition: Composition, resolveBlob: CompositionMediaResolver, options: RenderOptions = {}): Promise<Blob> {
  const config: VideoEncoderConfig = {
    codec: "avc1.420020", width: 720, height: 1280, bitrate: BITRATE, framerate: COMPOSITION_FPS,
    avc: { format: "avc" },
  };
  const { signal } = options;
  if (typeof VideoEncoder === "undefined" || !(await VideoEncoder.isConfigSupported(config)).supported) {
    throw new Error("This browser cannot encode H.264 video at 720 × 1280.");
  }
  const inputs = new Map<string, VideoInput>();
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target });
  const source = new EncodedVideoPacketSource("avc");
  let encoder: VideoEncoder | undefined;
  let error: unknown;
  let written = Promise.resolve();
  let started = false;
  let timeline: RenderTimeline | undefined;
  try {
    let inputBytes = 0;
    for (const scene of composition.scenes) {
      signal?.throwIfAborted();
      const ref = scene.mediaRef;
      if (!ref || inputs.has(ref)) continue;
      const blob = await resolveBlob(ref);
      if (!blob) throw new Error("An approved media clip is unavailable.");
      inputBytes += blob.size;
      if (blob.size > MAX_CLIP_BYTES || inputBytes > MAX_INPUT_BYTES) throw new Error("Media clips exceed the export size limit.");
      const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer())), b => b.toString(16).padStart(2, "0")).join("");
      if (hash !== ref.slice(ref.lastIndexOf(".") + 1)) throw new Error("An approved media clip failed its integrity check.");
      const video = document.createElement("video");
      const url = URL.createObjectURL(blob);
      const input: VideoInput = { video, url };
      inputs.set(ref, input);
      video.preload = "auto";
      video.muted = true;
      const loaded = waitForVideo(video, "loadeddata", signal);
      video.src = url;
      await loaded;
      input.image = {
        width: video.videoWidth, height: video.videoHeight,
        draw: (context, x, y, width, height) => context.drawImage(video, x, y, width, height),
      };
    }
    for (const scene of composition.scenes) {
      const clip = scene.mediaRef ? inputs.get(scene.mediaRef)?.video : undefined;
      if (clip && (!Number.isFinite(clip.duration) || clip.duration + 0.000001 < scene.frames / COMPOSITION_FPS)) {
        throw new Error("An approved media clip is shorter than its scene.");
      }
    }
    const canvas = document.createElement("canvas");
    canvas.width = COMPOSITION_WIDTH;
    canvas.height = COMPOSITION_HEIGHT;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas rendering is unavailable in this browser.");
    timeline = await openRenderTimeline(composition, signal);
    output.addVideoTrack(source, { frameRate: COMPOSITION_FPS });
    await output.start();
    started = true;
    encoder = new VideoEncoder({
      error: value => { error = value; },
      output: (chunk, metadata) => {
        const packet = EncodedPacket.fromEncodedChunk(chunk);
        written = written.then(() => source.add(packet, metadata)).catch(value => { error = value; });
      },
    });
    encoder.configure(config);
    for (let frame = 0; frame < composition.totalFrames; frame++) {
      if (error) throw error;
      const { sceneIndex, sceneFrame } = await timeline.seek(frame);
      const ref = composition.scenes[sceneIndex]!.mediaRef;
      const input = ref ? inputs.get(ref) : undefined;
      if (input) {
        const time = (sceneFrame + 0.25) / COMPOSITION_FPS;
        if (Math.abs(input.video.currentTime - time) > 0.000001) {
          const sought = waitForVideo(input.video, "seeked", signal);
          input.video.currentTime = time;
          await sought;
        }
      }
      drawCompositionFrame(ctx, composition, sceneIndex, sceneFrame, input?.image);
      const timestamp = Math.round(frame * 1e6 / COMPOSITION_FPS);
      const sample = new VideoFrame(canvas, { timestamp, duration: Math.round((frame + 1) * 1e6 / COMPOSITION_FPS) - timestamp });
      try { encoder.encode(sample, { keyFrame: frame % (2 * COMPOSITION_FPS) === 0 }); }
      finally { sample.close(); }
      if (encoder.encodeQueueSize >= 8) { await encoder.flush(); await written; }
      options.onProgress?.(frame + 1, composition.totalFrames);
    }
    await encoder.flush();
    await written;
    if (error) throw error;
    await output.finalize();
    started = false;
    if (!target.buffer || target.buffer.byteLength > MAX_RENDER_BYTES) throw new Error("The MP4 exceeds the 15 MiB storage limit. Shorten the project and try again.");
    return new Blob([target.buffer], { type: "video/mp4" });
  } finally {
    timeline?.close();
    if (encoder && encoder.state !== "closed") encoder.close();
    await written;
    if (started) await output.cancel();
    for (const { video, url } of inputs.values()) {
      video.removeAttribute("src");
      video.load();
      URL.revokeObjectURL(url);
    }
  }
}
