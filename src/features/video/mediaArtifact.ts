import { useEffect, useState } from "react";
import { isMediaArtifactRef } from "../../domain/video";
import { admitted, channel } from "../../bridge/channel";
import { useScope } from "../../bridge/scope";

export interface MediaArtifactPayload {
  bytes: ArrayBuffer;
  mime_type: string;
  sha256?: string;
}

export type MediaArtifactFetcher = (mediaRef: string) => Promise<MediaArtifactPayload | null>;

export interface MediaArtifactResolver {
  peek: (mediaRef: string) => string | null | undefined;
  resolve: (mediaRef: string) => Promise<string | null>;
  revokeAll: () => void;
}

/**
 * Resolve `med_<jobId>.<sha256>` refs into object URLs with an in-memory cache
 * and deduplicated in-flight fetches so timeline scrubs never re-download clips.
 */
export function createMediaArtifactResolver(fetcher: MediaArtifactFetcher): MediaArtifactResolver {
  const cache = new Map<string, string | null>();
  const inflight = new Map<string, Promise<string | null>>();

  const resolve = (rawRef: string): Promise<string | null> => {
    const mediaRef = rawRef.trim();
    if (!isMediaArtifactRef(mediaRef)) return Promise.resolve(null);
    if (cache.has(mediaRef)) return Promise.resolve(cache.get(mediaRef) ?? null);
    const pending = inflight.get(mediaRef);
    if (pending) return pending;

    const promise = (async (): Promise<string | null> => {
      try {
        const result = await fetcher(mediaRef);
        if (
          !result ||
          !(result.bytes instanceof ArrayBuffer) ||
          result.bytes.byteLength < 1 ||
          typeof result.mime_type !== "string" ||
          !result.mime_type.trim()
        ) {
          return null;
        }
        const blobUrl = URL.createObjectURL(new Blob([result.bytes], { type: result.mime_type }));
        cache.set(mediaRef, blobUrl);
        return blobUrl;
      } catch {
        return null;
      } finally {
        inflight.delete(mediaRef);
      }
    })();

    inflight.set(mediaRef, promise);
    return promise;
  };

  return {
    peek: (rawRef) => cache.get(rawRef.trim()),
    resolve,
    revokeAll: () => {
      for (const url of cache.values()) {
        if (url && typeof URL.revokeObjectURL === "function") {
          try {
            URL.revokeObjectURL(url);
          } catch {
            // Ignore cleanup errors in non-DOM test runtimes.
          }
        }
      }
      cache.clear();
      inflight.clear();
    },
  };
}

let sharedResolver: MediaArtifactResolver | null = null;

function getSharedResolver(): MediaArtifactResolver {
  sharedResolver ??= createMediaArtifactResolver(async (mediaRef) => {
    const snap = channel.bridge.getSnapshot();
    if (!snap || !admitted("media.artifact.read", snap.actions)) return null;
    const reply = (await channel.call(
      { installId: snap.scope.installId, digest: snap.digest },
      "media.artifact.read",
      { media_ref: mediaRef },
      { quiet: true },
    )) as MediaArtifactPayload | null;
    return reply;
  });
  return sharedResolver;
}

/**
 * Load a playable `blob:` URL for an opaque `med_<jobId>.<sha256>` clip when
 * the host grant includes `media.artifact.read`; returns `null` cleanly otherwise.
 */
export function useMediaArtifactUrl(mediaRef: string | null | undefined): string | null {
  const scope = useScope();
  const normalized = mediaRef?.trim() ?? "";
  const canRead =
    isMediaArtifactRef(normalized) &&
    scope !== null &&
    admitted("media.artifact.read", scope.actions);

  const [resolvedUrl, setResolvedUrl] = useState<string | null>(() =>
    canRead ? (getSharedResolver().peek(normalized) ?? null) : null,
  );

  useEffect(() => {
    if (!canRead) {
      setResolvedUrl(null);
      return;
    }
    const cached = getSharedResolver().peek(normalized);
    if (cached !== undefined) {
      setResolvedUrl(cached);
      return;
    }
    let active = true;
    void getSharedResolver()
      .resolve(normalized)
      .then((url) => {
        if (active) setResolvedUrl(url);
      });
    return () => {
      active = false;
    };
  }, [canRead, normalized]);

  return canRead ? resolvedUrl : null;
}
