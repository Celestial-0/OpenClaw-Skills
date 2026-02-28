import { readFileSync, writeFileSync, mkdirSync, existsSync } from "fs";
import { join } from "path";
import { DEFAULT_CACHE_DIR } from "./config.ts";

// ─── Cached video shape ───────────────────────────────────────────────────────

export interface CachedVideo {
  video_id: string;
  title: string;
  channel: string;
  duration: string;
  duration_seconds: number;
  url: string;
  published?: string;
  transcript: string | null;
  view_count?: number;
  like_count?: number;
  cached_at: string;
}

// ─── File path helpers ────────────────────────────────────────────────────────

function cachePath(videoId: string, cacheDir: string): string {
  return join(cacheDir, `${videoId}.json`);
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Read a cached video from disk. Returns null if not found or unreadable.
 */
export function readCache(
  videoId: string,
  cacheDir: string = DEFAULT_CACHE_DIR,
): CachedVideo | null {
  try {
    const p = cachePath(videoId, cacheDir);
    if (!existsSync(p)) return null;
    return JSON.parse(readFileSync(p, "utf8")) as CachedVideo;
  } catch {
    return null;
  }
}

/**
 * Write a video's data to the cache directory.
 */
export function writeCache(
  data: CachedVideo,
  cacheDir: string = DEFAULT_CACHE_DIR,
): void {
  try {
    mkdirSync(cacheDir, { recursive: true });
    writeFileSync(cachePath(data.video_id, cacheDir), JSON.stringify(data, null, 2), "utf8");
  } catch {
    // Non-fatal — caching is best-effort
  }
}

/**
 * Check whether a video is already cached.
 */
export function isCached(
  videoId: string,
  cacheDir: string = DEFAULT_CACHE_DIR,
): boolean {
  return existsSync(cachePath(videoId, cacheDir));
}
