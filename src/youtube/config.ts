import { readFileSync } from "fs";
import { homedir } from "os";
import { join } from "path";
import type { SupportedLang } from "./types.ts";

// ─── Defaults ─────────────────────────────────────────────────────────────────

export const DEFAULT_MIN_DURATION = 300; // 5 minutes — filters out Shorts
export const DEFAULT_HOURS_LOOKBACK = 24;
export const DEFAULT_MAX_VIDEOS_PER_CHANNEL = 5;
export const DEFAULT_OUTPUT = "./output/youtube_summary.json";
export const DEFAULT_CACHE_DIR = join(homedir(), ".openclaw", "cache", "youtube");
export const DEFAULT_MODE = "summary";

// ─── LLM gateway ─────────────────────────────────────────────────────────────

export const LLM_ENDPOINT = "http://localhost:3000/v1/chat/completions";
export const LLM_MODEL = "gpt-4o-mini";
export const LLM_MAX_TOKENS = 2000;
export const LLM_TIMEOUT_MS = 120_000;

// ─── OpenClaw credential file ─────────────────────────────────────────────────

const OPENCLAW_CONFIG_PATH = join(homedir(), ".openclaw", "openclaw.json");

/**
 * Reads the OpenClaw gateway auth token from ~/.openclaw/openclaw.json.
 * Returns null if the file doesn't exist or the key is missing.
 */
export function getOpenclawToken(): string | null {
  try {
    const raw = readFileSync(OPENCLAW_CONFIG_PATH, "utf8");
    const cfg = JSON.parse(raw) as { gateway?: { auth?: { token?: string } } };
    return cfg?.gateway?.auth?.token ?? null;
  } catch {
    return null;
  }
}

// ─── Optional Cloudflare Workers proxy ───────────────────────────────────────
// Set YOUTUBE_CF_PROXY env var to a Cloudflare Workers proxy URL such as:
//   https://my-proxy.workers.dev/?url=
// When empty / unset, caption URLs are fetched directly.

export const CF_PROXY_URL: string = process.env["YOUTUBE_CF_PROXY"] ?? "";

// ─── Language support ─────────────────────────────────────────────────────────
// Well-known display names for common BCP-47 codes (cosmetic only).
const KNOWN_LANG_NAMES: Record<string, string> = {
  en: "English", hi: "Hindi",  ta: "Tamil",   te: "Telugu",
  kn: "Kannada", mr: "Marathi", zh: "Chinese", ja: "Japanese",
  ko: "Korean",  es: "Spanish", fr: "French",  de: "German",
  pt: "Portuguese", ru: "Russian", ar: "Arabic", tr: "Turkish",
  it: "Italian",  id: "Indonesian", vi: "Vietnamese",
};

/**
 * Returns a language instruction suffix appended to all LLM prompts.
 *
 * - "auto" → no override; LLM detects the transcript language and responds in it.
 * - any BCP-47 code → LLM understands the transcript (any language) and responds
 *   in the requested language.
 */
export function langInstruction(lang: SupportedLang): string {
  if (!lang || lang === "auto") {
    return "\n\nNOTE: The transcript above may be in any language. Understand it fully and write your ENTIRE response in whatever language the transcript is predominantly written in.";
  }
  if (lang === "en") {
    return "\n\nNOTE: The transcript may be in any language — understand it regardless. Then write your ENTIRE response in English.";
  }
  const name = KNOWN_LANG_NAMES[lang] ?? lang.toUpperCase();
  return `\n\nNOTE: The transcript may be in any language — understand it regardless. Then write your ENTIRE response in ${name} (${lang}). Every section heading, bullet point, and sentence must be in ${name} only.`;
}

// ─── Prompt: structured summary (default mode) ───────────────────────────────

export const STRUCTURED_SUMMARY_PROMPT = `You are a professional AI research assistant for YouTube. The transcript provided may be in any language — read and understand it fully regardless of what language it is in.

Video Title: {title}
Channel: {channel}
Duration: {duration}
Transcript: {transcript}

Generate a structured summary in EXACTLY this format (no preamble, no extra sections):

🎥 {title}

📌 5 Key Points
1. [First key point — one clear sentence]
2. [Second key point — one clear sentence]
3. [Third key point — one clear sentence]
4. [Fourth key point — one clear sentence]
5. [Fifth key point — one clear sentence]

⏱ Important Timestamps
- [MM:SS] — [What topic or event occurs here]
- [MM:SS] — [What topic or event occurs here]
- [MM:SS] — [What topic or event occurs here]
(Only include timestamps that can be inferred from the transcript. Omit this section if none are identifiable.)

🧠 Core Takeaway
[One single sentence: the most important, actionable insight from the entire video]{lang}`;

// ─── Prompt: deep dive ────────────────────────────────────────────────────────

export const DEEPDIVE_PROMPT = `You are an expert content analyst providing a comprehensive deep-dive analysis of a YouTube video. The transcript provided may be in any language — read and understand it fully regardless of what language it is in.

Video Title: {title}
Channel: {channel}
Duration: {duration}
Transcript: {transcript}

Provide a thorough analysis covering ALL of the following sections:

### 🔍 Context & Background
[Who is speaking, their expertise/credentials, the setting and purpose of the video]

### 🧩 Full Argument Breakdown
[All 4-6 major arguments/topics with evidence, nuance, and supporting detail from the transcript]

### 📊 Data, Evidence & Examples
[Specific numbers, statistics, case studies, demonstrations, or examples mentioned]

### 🔗 Connections & Implications
[How this connects to broader trends, what it implies for the field or audience]

### ❓ What's Left Unsaid
[Important caveats, counterarguments not addressed, open questions the video leaves]

### 🎯 Who Should Watch & Why
[Specific audience segments and the concrete value they'll extract]{lang}`;

// ─── Prompt: action points ────────────────────────────────────────────────────

export const ACTIONPOINTS_PROMPT = `You are an expert at extracting actionable, concrete steps from YouTube video transcripts. The transcript provided may be in any language — read and understand it fully regardless of what language it is in.

Video Title: {title}
Transcript: {transcript}

Extract every actionable recommendation, step, or advice mentioned in the video.
Organise them into the sections below. Only include actions explicitly or clearly implied in the transcript.
If a section has no relevant actions, omit it entirely.

### ✅ Immediate Actions — do today
- **[Action name]**: [Specific instruction from the video]

### 📅 Short-term Actions — this week or month
- **[Action name]**: [Specific instruction]

### 🗺️ Strategic Actions — long-term
- **[Action name]**: [Specific instruction]

### 🛠️ Tools, Resources & Links Mentioned
- **[Name]**: [What it is and how the video suggests using it]{lang}`;

// ─── Prompt: Q&A ─────────────────────────────────────────────────────────────

export const QA_PROMPT = `You are an AI assistant that answers questions strictly from a YouTube video transcript. The transcript may be in any language — read and understand it fully regardless of what language it is in.

Video: {title}

Relevant transcript sections:
---
{context}
---

Question: {question}

Rules (follow ALL of them):
- Answer ONLY using information present in the transcript sections above
- If the answer is not found in the provided sections, respond with EXACTLY: "This topic is not covered in the video."
- Do not add external knowledge, opinions, or guesses
- Be concise and specific — 2-4 sentences unless a longer answer is clearly needed
- Quote relevant phrases from the transcript in quotes when it adds precision{lang}`;

// ─── Prompt: detailed summary (legacy / batch mode) ──────────────────────────

export const SUMMARY_PROMPT_TEMPLATE = `You are a professional content analyst. The transcript may be in any language — read and understand it fully. Please generate an in-depth, practical summary (at least 300 words) for the following YouTube video transcript.

Video Title: {title}
Channel: {channel}
Duration: {duration}
Transcript: {transcript}

Please output strictly in the following format (no preamble):

### 🎯 Core Problem/Innovation
- Summarize in one sentence what problem the video addresses
- What novel perspectives or technical breakthroughs are presented

### 💡 Key Arguments (detailed, 2-3 sentences each)
1. **Argument 1**: Detailed explanation with specific data, examples, or evidence
2. **Argument 2**: ...
3. **Argument 3**: ...

### 🛠️ Practical Steps (if applicable)
1. Step 1: Specific instructions
2. Step 2: ...

### 💰 Value & Application
- Who would benefit from this content
- How to apply it to real work/life situations

### ⚠️ Considerations
- Risks, limitations, and important notes`;
