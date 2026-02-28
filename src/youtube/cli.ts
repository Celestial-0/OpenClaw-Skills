import { readFileSync, mkdirSync, writeFileSync } from "fs";
import { dirname, resolve } from "path";
import {
  DEFAULT_CACHE_DIR,
  DEFAULT_HOURS_LOOKBACK,
  DEFAULT_MAX_VIDEOS_PER_CHANNEL,
  DEFAULT_MIN_DURATION,
  DEFAULT_MODE,
  DEFAULT_OUTPUT,
} from "./config.ts";
import { getChannelVideos, getVideoDetails } from "./youtube.ts";
import { getTranscript } from "./transcript.ts";
import {
  generateStructuredSummary,
  generateDeepDive,
  generateActionPoints,
  generateSummary,
} from "./llm.ts";
import { readCache, writeCache } from "./cache.ts";
import { answerQuestion } from "./qa.ts";
import type {
  AppConfig,
  OutputJson,
  QAResult,
  SingleVideoOutput,
  SkillMode,
  SupportedLang,
  SummaryStats,
  VideoResult,
} from "./types.ts";

// ─── Args ─────────────────────────────────────────────────────────────────────

interface ParsedArgs {
  url?: string;
  videoId?: string;
  channel?: string;
  config?: string;
  daily: boolean;
  hours: number;
  output: string;
  mode: SkillMode;
  question?: string;
  lang: SupportedLang;
  cacheDir: string;
}

function parseArgs(): ParsedArgs {
  const argv = process.argv.slice(2);
  const args: ParsedArgs = {
    daily: false,
    hours: DEFAULT_HOURS_LOOKBACK,
    output: DEFAULT_OUTPUT,
    mode: DEFAULT_MODE as SkillMode,
    lang: "auto",
    cacheDir: DEFAULT_CACHE_DIR,
  };

  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    const next = argv[i + 1];

    switch (flag) {
      case "--url":
        args.url = next;
        i++;
        break;
      case "--video-id":
        args.videoId = next;
        i++;
        break;
      case "--channel":
        args.channel = next;
        i++;
        break;
      case "--config":
        args.config = next;
        i++;
        break;
      case "--daily":
        args.daily = true;
        break;
      case "--hours":
        args.hours = parseInt(next ?? "", 10) || DEFAULT_HOURS_LOOKBACK;
        i++;
        break;
      case "--output":
        args.output = next ?? DEFAULT_OUTPUT;
        i++;
        break;
      case "--mode":
        args.mode = (next as SkillMode) ?? "summary";
        i++;
        break;
      case "--question":
        args.question = next;
        i++;
        break;
      case "--lang":
        args.lang = next ?? "auto";
        i++;
        break;
      case "--cache-dir":
        args.cacheDir = next ?? DEFAULT_CACHE_DIR;
        i++;
        break;
    }
  }

  return args;
}

// ─── Video ID extraction ──────────────────────────────────────────────────────

function extractVideoId(url: string): string {
  // Handles: ?v=ID, /shorts/ID, youtu.be/ID
  const vParam = url.match(/[?&]v=([^&]+)/)?.[1];
  if (vParam) return vParam;

  const shortsMatch = url.match(/\/shorts\/([^/?&]+)/)?.[1];
  if (shortsMatch) return shortsMatch;

  const shortUrl = url.match(/youtu\.be\/([^/?&]+)/)?.[1];
  if (shortUrl) return shortUrl;

  // Last segment fallback
  return url.split(/[/=&?]/).filter(Boolean).at(-1) ?? url;
}

// ─── Single video processor ───────────────────────────────────────────────────

export async function processVideo(
  videoId: string,
  opts: {
    mode?: SkillMode;
    question?: string;
    lang?: SupportedLang;
    cacheDir?: string;
    titleHint?: string;
    channelHint?: string;
  } = {},
): Promise<VideoResult | SingleVideoOutput | QAResult> {
  const mode = opts.mode ?? "summary";
  const lang = opts.lang ?? "en";
  const cacheDir = opts.cacheDir ?? DEFAULT_CACHE_DIR;

  console.log(`📹 Processing: ${videoId}  [mode=${mode} lang=${lang}]`);

  // ── Try cache first ────────────────────────────────────────────────────────
  let cached = readCache(videoId, cacheDir);
  let title: string;
  let channel: string;
  let duration: string;
  let durationSeconds: number;
  let published: string | undefined;
  let transcript: string | null;
  let viewCount: number | undefined;
  let likeCount: number | undefined;
  let wasCached = false;

  if (cached) {
    console.log(`  💾 Loaded from cache`);
    wasCached = true;
    title = cached.title;
    channel = cached.channel;
    duration = cached.duration;
    durationSeconds = cached.duration_seconds;
    published = cached.published;
    transcript = cached.transcript ?? null;
    viewCount = cached.view_count;
    likeCount = cached.like_count;
  } else {
    // ── Fetch details ────────────────────────────────────────────────────────
    const details = await getVideoDetails(videoId);
    if (!details) {
      return {
        video_id: videoId,
        title: opts.titleHint ?? "Unknown",
        url: `https://www.youtube.com/watch?v=${videoId}`,
        error: "Failed to fetch video details",
      } as VideoResult;
    }

    // Shorts skip check
    if (details.duration_seconds > 0 && details.duration_seconds < DEFAULT_MIN_DURATION) {
      console.log(`  ⏭️  Skipping Short (${details.duration})`);
      return {
        video_id: videoId,
        title: opts.titleHint ?? details.title ?? "Unknown",
        url: `https://www.youtube.com/watch?v=${videoId}`,
        channel: opts.channelHint ?? details.channel ?? "Unknown",
        duration: details.duration,
        has_transcript: false,
        summary: "⏭️ Skipped: video is under 5 minutes (likely a Short).",
        metadata: { view_count: details.view_count, like_count: details.like_count },
      } as VideoResult;
    }

    title = opts.titleHint ?? details.title ?? "Unknown";
    channel = opts.channelHint ?? details.channel ?? "Unknown";
    duration = details.duration;
    durationSeconds = details.duration_seconds;
    published = details.published;
    viewCount = details.view_count;
    likeCount = details.like_count;

    transcript = await getTranscript(videoId);

    // Write to cache
    writeCache(
      {
        video_id: videoId,
        title,
        channel,
        duration,
        duration_seconds: durationSeconds,
        url: `https://www.youtube.com/watch?v=${videoId}`,
        published,
        transcript: transcript,
        view_count: viewCount,
        like_count: likeCount,
        cached_at: new Date().toISOString(),
      },
      cacheDir,
    );
  }

  const hasTranscript = transcript !== null && transcript.length > 0;
  const url = `https://www.youtube.com/watch?v=${videoId}`;

  // ── Route by mode ──────────────────────────────────────────────────────────

  // Q&A mode
  if (mode === "qa") {
    if (!opts.question) {
      console.error("❌ --question is required for --mode qa");
      process.exit(1);
    }
    if (!hasTranscript) {
      return {
        mode: "qa",
        video_id: videoId,
        title,
        question: opts.question,
        answer: "⚠️ No transcript available for this video — cannot answer questions.",
        grounded: false,
        lang,
      } as QAResult;
    }
    console.log(`  ✅ Transcript: ${transcript!.length} chars`);
    const qaResult = await answerQuestion(videoId, title, transcript!, opts.question, lang);
    return qaResult;
  }

  // Batch-compatible VideoResult for channel/daily modes when mode=summary
  // (these callers don't pass mode explicitly — keep backward compat)
  if (mode === "summary" && !opts.mode) {
    const result: VideoResult = {
      video_id: videoId,
      title,
      url,
      channel,
      duration,
      published,
      has_transcript: hasTranscript,
      metadata: { view_count: viewCount ?? 0, like_count: likeCount ?? 0 },
    };

    if (hasTranscript && transcript) {
      console.log(`  ✅ Transcript: ${transcript.length} chars`);
      const summary = await generateSummary(title, channel, duration, transcript);
      result.summary = summary
        ?? "⚠️ Summary generation failed. Check your OpenClaw token and gateway.";
      if (summary) console.log(`  ✅ Summary: ${summary.length} chars`);
    } else {
      result.summary = `📺 **No transcript available**\n\nThis video does not have captions.\n\nTitle: ${title}`;
      console.log(`  ⚠️  No transcript available`);
    }

    return result;
  }

  // Single-video modes (summary / deepdive / actionpoints) → SingleVideoOutput
  if (!hasTranscript || !transcript) {
    return {
      mode,
      video_id: videoId,
      title,
      channel,
      duration,
      url,
      lang,
      output: "⚠️ No transcript available for this video.",
      has_transcript: false,
      cached: wasCached,
    } as SingleVideoOutput;
  }

  console.log(`  ✅ Transcript: ${transcript.length} chars`);

  let output: string | null = null;

  if (mode === "summary") {
    output = await generateStructuredSummary(title, channel, duration, transcript, lang);
  } else if (mode === "deepdive") {
    output = await generateDeepDive(title, channel, duration, transcript, lang);
  } else if (mode === "actionpoints") {
    output = await generateActionPoints(title, transcript, lang);
  }

  return {
    mode,
    video_id: videoId,
    title,
    channel,
    duration,
    url,
    lang,
    output: output ?? "⚠️ LLM call failed. Check your OpenClaw token and gateway.",
    has_transcript: true,
    cached: wasCached,
  } as SingleVideoOutput;
}

// ─── Output writer ────────────────────────────────────────────────────────────

function writeOutput(outputPath: string, data: object): void {
  const resolved = resolve(outputPath);
  mkdirSync(dirname(resolved), { recursive: true });
  writeFileSync(resolved, JSON.stringify(data, null, 2), "utf8");
  console.log(`\n✅ Output written to: ${resolved}`);
}

function writeOutputJson(outputPath: string, data: OutputJson): void {
  writeOutput(outputPath, data);
  console.log(
    `📊 Stats: total=${data.stats.total_videos}  with_transcript=${data.stats.with_transcript}  without_transcript=${data.stats.without_transcript}`,
  );
}

// ─── Main ─────────────────────────────────────────────────────────────────────

export async function main(): Promise<void> {
  const args = parseArgs();

  // Validate Q&A requirement
  if (args.mode === "qa" && !args.question && (args.url || args.videoId)) {
    console.error("❌ --question <text> is required when --mode qa");
    process.exit(1);
  }

  // ── Mode A: Single video (--url or --video-id) ──────────────────────────
  if (args.url || args.videoId) {
    const videoId = args.videoId ?? extractVideoId(args.url!);
    const result = await processVideo(videoId, {
      mode: args.mode,
      question: args.question,
      lang: args.lang,
      cacheDir: args.cacheDir,
    });
    writeOutput(args.output, result);
    return;
  }

  // ── Batch modes use the legacy VideoResult / OutputJson format ──────────
  const results: OutputJson = {
    generated_at: new Date().toISOString(),
    items: [],
    stats: { total_videos: 0, with_transcript: 0, without_transcript: 0 } as SummaryStats,
  };

  function recordResult(r: VideoResult): void {
    results.items.push(r);
    results.stats.total_videos++;
    if (r.has_transcript) {
      results.stats.with_transcript++;
    } else {
      results.stats.without_transcript++;
    }
  }

  // ── Mode B: Channel scan ────────────────────────────────────────────────
  if (args.channel) {
    const videos = await getChannelVideos(
      args.channel,
      args.hours,
      DEFAULT_MAX_VIDEOS_PER_CHANNEL,
    );
    console.log(`📺 Found ${videos.length} video(s) from channel`);

    for (const video of videos) {
      // Pass no explicit mode so backward-compat path in processVideo fires
      const result = await processVideo(video.id, {
        lang: args.lang,
        cacheDir: args.cacheDir,
        titleHint: video.title,
        channelHint: video.channel,
      });
      recordResult(result as VideoResult);
    }
  }

  // ── Mode C: Daily batch (config file) ──────────────────────────────────
  else if (args.daily && args.config) {
    let config: AppConfig;
    try {
      config = JSON.parse(readFileSync(args.config, "utf8")) as AppConfig;
    } catch (err) {
      console.error(`❌ Failed to read config file: ${args.config}`, (err as Error).message);
      process.exit(1);
      return;
    }

    const channels = config.channels ?? [];
    const hours = config.hours_lookback ?? args.hours;
    const maxVideos = config.max_videos_per_channel ?? DEFAULT_MAX_VIDEOS_PER_CHANNEL;

    console.log(`📺 Processing ${channels.length} channel(s)`);

    for (const ch of channels) {
      const channelId = ch.id ?? ch.url ?? "";
      const channelName = ch.name ?? "Unknown";

      if (!channelId) {
        console.warn(`⚠️  Skipping channel "${channelName}" — no id or url`);
        continue;
      }

      console.log(`\n🔍 Channel: ${channelName}`);
      const videos = await getChannelVideos(channelId, hours, maxVideos);
      console.log(`  Found ${videos.length} video(s)`);

      for (const video of videos) {
        const result = await processVideo(video.id, {
          lang: args.lang,
          cacheDir: args.cacheDir,
          titleHint: video.title,
          channelHint: channelName,
        });
        recordResult(result as VideoResult);
      }
    }
  }

  // ── No valid mode ───────────────────────────────────────────────────────
  else {
    console.error(`
YouTube Summarizer — OpenClaw Skill

Usage:
  bun run youtube --url <url> [--mode summary|qa|deepdive|actionpoints] [--lang en|hi|ta|te|kn|mr]
  bun run youtube --video-id <id> --mode qa --question "What is discussed about X?"
  bun run youtube --channel "UC_x5XG1OV2P6uZZ5FSM9Ttw" [--hours 24]
  bun run youtube --config ./config/channels.json --daily [--output ./output/daily.json]

Options:
  --url          <url>       Single video URL
  --video-id     <id>        Video ID (use cached data — no re-fetch)
  --mode         <mode>      summary | qa | deepdive | actionpoints  (default: summary)
  --question     <text>      Question to answer — required for --mode qa
  --lang         <code>      Output language: en|hi|ta|te|kn|mr  (default: en)
  --cache-dir    <path>      Transcript cache directory (default: ~/.openclaw/cache/youtube)
  --channel      <id>        Channel ID, @handle, or full URL — scan recent videos
  --config       <path>      Path to channels.json config file
  --daily                    Enable daily batch mode (requires --config)
  --hours        <n>         Hours to look back when scanning a channel (default: ${DEFAULT_HOURS_LOOKBACK})
  --output       <path>      Output JSON file path (default: ${DEFAULT_OUTPUT})

Requirements:
  - ~/.openclaw/openclaw.json must contain gateway.auth.token
  - OpenClaw LLM gateway running at http://localhost:3000

Optional:
  - YOUTUBE_CF_PROXY env var — Cloudflare Workers proxy URL to bypass rate limits
`);
    process.exit(1);
  }

  writeOutputJson(args.output, results);
}

// Run when executed directly (bun run youtube ...) or via index.ts
if (import.meta.main) {
  await main();
}
