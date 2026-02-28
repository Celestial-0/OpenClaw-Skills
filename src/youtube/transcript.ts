import YTDlpWrap from "yt-dlp-wrap";
import { tmpdir } from "os";
import { join } from "path";
import { readFile, rm, readdir, mkdir } from "fs/promises";
import { getInnertube } from "./client.ts";

// ─── Method 1: youtubei.js Innertube transcript API ─────────────────────────────

async function getTranscriptInnertube(videoId: string): Promise<string | null> {
  try {
    const yt = await getInnertube();
    const info = await yt.getInfo(videoId);
    const transcriptData = await info.getTranscript();

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const td = transcriptData as any;

    // Try multiple known response shapes across youtubei.js versions
    const body =
      td?.transcript?.content?.body ??
      td?.content?.body ??
      td?.body ?? null;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const segments: any[] = body?.initial_segments ?? body?.segments ?? [];

    const text = segments
      .map(
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (s: any) =>
          s?.snippet?.text ??
          s?.snippet?.runs?.[0]?.text ??
          s?.text?.[0]?.text ??
          "",
      )
      .filter(Boolean)
      .join(" ");

    if (text.length >= 50) return text;

    console.log(`  ℹ️  Innertube transcript: 0 segments or too short (${text.length} chars)`);
    return null;
  } catch (err) {
    console.log(`  ℹ️  Innertube transcript failed: ${(err as Error).message}`);
    return null;
  }
}

// ─── Method 2: youtube-transcript npm (fallback) ──────────────────────────────

async function getTranscriptYoutubeApi(videoId: string): Promise<string | null> {
  try {
    const { YoutubeTranscript } = await import("youtube-transcript");

    // Try auto-detect first (picks up any available language), then en explicitly
    const langsToTry: Array<string | undefined> = [undefined, "en"];
    let detectedLangs: string[] = [];

    for (const lang of langsToTry) {
      try {
        const opts = lang ? { lang } : {};
        const snippets = await YoutubeTranscript.fetchTranscript(videoId, opts);
        if (snippets && snippets.length > 0) {
          const text = snippets.map((s) => s.text).join(" ");
          if (text.length >= 50) return text;
        }
      } catch (err) {
        const msg = (err as Error).message;
        // Extract available languages from the error, e.g. "Available languages: hi"
        const m = msg.match(/Available languages:\s*([\w,\s]+)/i);
        if (m) {
          detectedLangs = m[1]!.split(/[,\s]+/).map((l) => l.trim()).filter(Boolean);
        }
        console.log(`  ℹ️  youtube-transcript (lang=${lang ?? "auto"}) failed: ${msg}`);
        continue;
      }
    }

    // Retry with each language reported by the API
    for (const lang of detectedLangs) {
      try {
        const snippets = await YoutubeTranscript.fetchTranscript(videoId, { lang });
        if (snippets && snippets.length > 0) {
          const text = snippets.map((s) => s.text).join(" ");
          if (text.length >= 50) {
            console.log(`  ℹ️  youtube-transcript: fetched transcript in lang=${lang}`);
            return text;
          }
        }
      } catch (err) {
        console.log(`  ℹ️  youtube-transcript (lang=${lang}) retry failed: ${(err as Error).message}`);
        continue;
      }
    }

    return null;
  } catch (err) {
    console.log(`  ℹ️  youtube-transcript import failed: ${(err as Error).message}`);
    return null;
  }
}

// ─── Method 3: yt-dlp-wrap — works for auto-generated captions in any language ─
// Step 1: -j to detect available subtitle languages (no download, fast)
// Step 2: download only the best matching language
// This avoids downloading auto-translated tracks that often 429.

async function getTranscriptYtDlp(videoId: string): Promise<string | null> {
  const tmpDir = join(tmpdir(), `openclaw-${videoId}-${Date.now()}`);
  try {
    await mkdir(tmpDir, { recursive: true });
    const ytDlp = new YTDlpWrap("yt-dlp");
    const url = `https://www.youtube.com/watch?v=${videoId}`;

    // ── Step 1: get video JSON to find available subtitle languages ──────────
    const rawJson = await ytDlp.execPromise(["-j", "--no-warnings", url]);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const info: any = JSON.parse(rawJson);

    // Manual subs take priority over auto-generated
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const manualSubs: Record<string, any[]> = info.subtitles ?? {};
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const autoSubs: Record<string, any[]>  = info.automatic_captions ?? {};

    // Native language of the video (e.g. "hi", "en", "zh-Hans")
    // Prefer this over auto-translated versions to avoid 429s on CDN
    const nativeLang: string | undefined = info.language ?? undefined;

    const pick = (subs: Record<string, unknown>) => {
      const keys = Object.keys(subs).filter((l) => !l.startsWith("live_chat"));
      // 1. exact native lang  2. en  3. first available
      return (
        (nativeLang && keys.find((l) => l === nativeLang)) ??
        keys.find((l) => l === "en") ??
        keys[0]
      );
    };

    // Prefer manual subtitles; fall back to auto-generated
    const manualLang = pick(manualSubs);
    const autoLang   = pick(autoSubs);
    const lang       = manualLang ?? autoLang ?? null;
    const isAuto     = !manualLang;

    if (!lang) {
      console.log(`  ℹ️  yt-dlp: no subtitle tracks in video metadata`);
      return null;
    }

    console.log(`  ℹ️  yt-dlp: downloading lang=${lang} (${isAuto ? "auto-generated" : "manual"})`);

    // ── Step 2: download only the detected language ──────────────────────────
    const subFlag = isAuto ? "--write-auto-subs" : "--write-subs";
    await ytDlp.execPromise([
      subFlag,
      "--skip-download",
      "--sub-format", "json3",
      "--sub-langs", lang,
      "-o", join(tmpDir, "%(id)s.%(ext)s"),
      url,
    ]);

    const files = await readdir(tmpDir).catch(() => [] as string[]);
    const json3File = files.find((f) => f.endsWith(".json3"));

    if (!json3File) {
      const subFile = files.find((f) => /\.(vtt|srv\d?)$/.test(f));
      if (!subFile) {
        console.log(`  ℹ️  yt-dlp: no subtitle file written (files: ${files.join(", ") || "none"})`);
        return null;
      }
      const raw = await readFile(join(tmpDir, subFile), "utf8");
      const text = raw
        .replace(/<[^>]+>/g, "")
        .replace(/^(WEBVTT|Kind:|Language:).*/gm, "")
        .replace(/\d{2}:\d{2}:\d{2}[\d.,]* --> .*/g, "")
        .replace(/^\s*\d+\s*$/gm, "")
        .replace(/\n/g, " ")
        .replace(/\s{2,}/g, " ")
        .trim();
      console.log(`  ℹ️  yt-dlp: parsed ${subFile} (${text.length} chars)`);
      return text.length >= 50 ? text : null;
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const data: { events?: any[] } = JSON.parse(
      await readFile(join(tmpDir, json3File), "utf8"),
    );
    const text = (data.events ?? [])
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .flatMap((e: any) => e.segs ?? [])
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .map((s: any) => s.utf8 ?? "")
      .join(" ")
      .replace(/\n/g, " ")
      .replace(/\s{2,}/g, " ")
      .trim();

    console.log(`  ℹ️  yt-dlp: parsed ${json3File} (${text.length} chars)`);
    return text.length >= 50 ? text : null;
  } catch (err) {
    console.log(`  ℹ️  yt-dlp transcript failed: ${(err as Error).message.substring(0, 160)}`);
    return null;
  } finally {
    await rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Attempt to retrieve a transcript for a YouTube video.
 *
 * Order of attempts:
 *   1. youtubei.js Innertube transcript panel API
 *   2. youtube-transcript npm (auto-detects available languages)
 *   3. yt-dlp-wrap — handles auto-generated captions in any language
 *
 * Returns the plain-text transcript string, or null if unavailable.
 */
export async function getTranscript(videoId: string): Promise<string | null> {
  const innertube = await getTranscriptInnertube(videoId);
  if (innertube) return innertube;

  const api = await getTranscriptYoutubeApi(videoId);
  if (api) return api;

  const ytdlp = await getTranscriptYtDlp(videoId);
  if (ytdlp) return ytdlp;

  return null;
}
