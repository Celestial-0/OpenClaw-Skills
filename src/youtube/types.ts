// ─── Languages ────────────────────────────────────────────────────────────────
// Any BCP-47 language code is accepted (e.g. "en", "hi", "zh", "auto").
// "auto" means: detect transcript language and respond in that same language.

export type SupportedLang = string;

// ─── Skill modes ──────────────────────────────────────────────────────────────

export type SkillMode = "summary" | "qa" | "deepdive" | "actionpoints";

// ─── Q&A result ──────────────────────────────────────────────────────────────

export interface QAResult {
  mode: "qa";
  video_id: string;
  title: string;
  question: string;
  answer: string;
  grounded: boolean;
  lang: SupportedLang;
}

// ─── Single-video structured output ──────────────────────────────────────────

export interface SingleVideoOutput {
  mode: SkillMode;
  video_id: string;
  title: string;
  channel: string;
  duration: string;
  url: string;
  lang: SupportedLang;
  output: string;
  has_transcript: boolean;
  cached: boolean;
}

// ─── Channel / Config types ───────────────────────────────────────────────────

export interface ChannelEntry {
  name: string;
  id?: string;
  url?: string;
}

export interface AppConfig {
  channels: ChannelEntry[];
  hours_lookback?: number;
  min_duration_seconds?: number;
  max_videos_per_channel?: number;
}

// ─── yt-dlp flat-playlist entry ──────────────────────────────────────────────

export interface FlatPlaylistEntry {
  id: string;
  title?: string;
  channel?: string;
  uploader?: string;
  duration?: number;
}

export interface FlatPlaylistResult {
  entries: FlatPlaylistEntry[];
}

// ─── Internal video list item ─────────────────────────────────────────────────

export interface VideoListItem {
  id: string;
  title: string;
  channel: string;
  url: string;
  duration_hint?: number;
}

// ─── Video metadata from yt-dlp ───────────────────────────────────────────────

export interface VideoDetails {
  title: string;
  channel: string;
  duration_seconds: number;
  duration: string;
  description: string;
  published: string;
  view_count: number;
  like_count: number;
}

// ─── Processing result ───────────────────────────────────────────────────────

export interface VideoMetadata {
  view_count: number;
  like_count: number;
}

export interface VideoResult {
  video_id: string;
  title: string;
  url: string;
  channel?: string;
  duration?: string;
  published?: string;
  has_transcript?: boolean;
  summary?: string;
  metadata?: VideoMetadata;
  error?: string;
}

// ─── Output JSON shape ────────────────────────────────────────────────────────

export interface SummaryStats {
  total_videos: number;
  with_transcript: number;
  without_transcript: number;
}

export interface OutputJson {
  generated_at: string;
  items: VideoResult[];
  stats: SummaryStats;
}
