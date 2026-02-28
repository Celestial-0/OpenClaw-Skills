import { getInnertube } from "./client.ts";
import { DEFAULT_MIN_DURATION } from "./config.ts";
import type { VideoDetails, VideoListItem } from "./types.ts";

// ─── Channel ID resolution ────────────────────────────────────────────────────

/**
 * Given a bare UCxxxxx ID, @handle, or full URL, return a UCxxxxx channel ID.
 * Scrapes the YouTube channel page to extract the canonical ID when needed.
 */
async function resolveChannelId(input: string): Promise<string | null> {
  // Already a raw channel ID
  if (/^UC[\w-]{22}$/.test(input)) return input;

  // Build the URL to fetch
  let url: string;
  if (input.startsWith("http")) {
    url = input.replace(/\/videos\/?$/, "");
  } else {
    const handle = input.startsWith("@") ? input : `@${input}`;
    url = `https://www.youtube.com/${handle}`;
  }

  try {
    const html = await fetch(url, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        "Accept-Language": "en-US,en;q=0.9",
      },
      signal: AbortSignal.timeout(15_000),
    }).then((r) => r.text());

    const m = html.match(/"channelId":"(UC[\w-]{22})"/);
    return m?.[1] ?? null;
  } catch {
    return null;
  }
}

// ─── Channel listing via YouTube RSS ─────────────────────────────────────────

function decodeXmlEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'");
}

/**
 * Fetch and parse YouTube's public RSS feed for a channel.
 * Returns up to `maxVideos` entries (feed delivers the 15 most recent videos).
 * Duration is not available from RSS; Shorts filtering happens in processVideo()
 * after getVideoDetails() provides the exact duration.
 */
async function fetchChannelRSS(
  channelId: string,
  maxVideos: number,
): Promise<VideoListItem[]> {
  const feedUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`;

  const xml = await fetch(feedUrl, {
    signal: AbortSignal.timeout(15_000),
  }).then((r) => r.text());

  const videos: VideoListItem[] = [];
  const entryRe = /<entry>([\s\S]*?)<\/entry>/g;
  let m: RegExpExecArray | null;

  while ((m = entryRe.exec(xml)) !== null && videos.length < maxVideos) {
    const entry = m[1]!;
    const videoId = entry.match(/<yt:videoId>([^<]+)<\/yt:videoId>/)?.[1];
    if (!videoId) continue;

    const rawTitle = entry.match(/<title>([^<]*)<\/title>/)?.[1] ?? "Unknown";
    const rawChannel = entry.match(/<name>([^<]*)<\/name>/)?.[1] ?? "Unknown";

    videos.push({
      id: videoId,
      title: decodeXmlEntities(rawTitle),
      channel: decodeXmlEntities(rawChannel),
      url: `https://www.youtube.com/watch?v=${videoId}`,
    });
  }

  return videos;
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Get recent videos from a YouTube channel.
 * Accepts: UCxxxxx ID, @handle, or full channel URL.
 */
export async function getChannelVideos(
  channelId: string,
  _hours: number,
  maxVideos: number,
): Promise<VideoListItem[]> {
  const resolvedId = await resolveChannelId(channelId);
  if (!resolvedId) {
    console.error(`⚠️  Could not resolve channel ID for: ${channelId}`);
    return [];
  }

  try {
    return await fetchChannelRSS(resolvedId, maxVideos);
  } catch (err) {
    console.error(`⚠️  RSS feed error for ${channelId}:`, (err as Error).message);
    return [];
  }
}

/**
 * Fetch detailed metadata for a single video via the Innertube API.
 */
export async function getVideoDetails(
  videoId: string,
): Promise<VideoDetails | null> {
  const yt = await getInnertube();

  try {
    const info = await yt.getInfo(videoId);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const basic = info.basic_info as any;

    const dur: number = Number(basic.duration ?? 0);
    const mins = Math.floor(dur / 60);
    const secs = dur % 60;

    return {
      title: String(basic.title ?? ""),
      channel: String(basic.channel?.name ?? basic.author ?? ""),
      duration_seconds: dur,
      duration: `${mins}:${String(secs).padStart(2, "0")}`,
      description: String(basic.short_description ?? basic.description ?? "").slice(0, 1000),
      published: String(basic.upload_date ?? ""),
      view_count: Number(basic.view_count ?? 0),
      like_count: Number(basic.like_count ?? 0),
    };
  } catch (err) {
    console.error(`⚠️  Failed to get details for ${videoId}:`, (err as Error).message);
    return null;
  }
}
