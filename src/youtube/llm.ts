import {
  ACTIONPOINTS_PROMPT,
  DEEPDIVE_PROMPT,
  getOpenclawToken,
  langInstruction,
  LLM_ENDPOINT,
  LLM_MAX_TOKENS,
  LLM_MODEL,
  LLM_TIMEOUT_MS,
  STRUCTURED_SUMMARY_PROMPT,
  SUMMARY_PROMPT_TEMPLATE,
} from "./config.ts";
import type { SupportedLang } from "./types.ts";

// ─── Types ────────────────────────────────────────────────────────────────────

interface ChatCompletionResponse {
  choices: Array<{
    message: { content: string };
  }>;
}

// ─── Core LLM caller ─────────────────────────────────────────────────────────

export async function callLLM(
  prompt: string,
  maxTokens: number = LLM_MAX_TOKENS,
): Promise<string | null> {
  const token = getOpenclawToken();
  if (!token) {
    console.error("⚠️  No OpenClaw token found in ~/.openclaw/openclaw.json");
    return null;
  }

  let response: Response;
  try {
    response = await fetch(LLM_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: LLM_MODEL,
        messages: [{ role: "user", content: prompt }],
        max_tokens: maxTokens,
      }),
      signal: AbortSignal.timeout(LLM_TIMEOUT_MS),
    });
  } catch (err) {
    console.error("⚠️  LLM request failed:", (err as Error).message);
    return null;
  }

  if (!response.ok) {
    console.error(`⚠️  LLM API error: HTTP ${response.status}`);
    return null;
  }

  let body: ChatCompletionResponse;
  try {
    body = (await response.json()) as ChatCompletionResponse;
  } catch {
    console.error("⚠️  Failed to parse LLM response JSON");
    return null;
  }

  return body.choices?.[0]?.message?.content ?? null;
}

// ─── Structured summary (default mode — Telegram-friendly) ───────────────────

/**
 * Generate a structured summary with 5 key points, timestamps, and core takeaway.
 * This is the default output shown to Telegram users after sending a YouTube link.
 */
export async function generateStructuredSummary(
  title: string,
  channel: string,
  duration: string,
  transcript: string,
  lang: SupportedLang = "en",
): Promise<string | null> {
  const prompt = STRUCTURED_SUMMARY_PROMPT
    .replace(/{title}/g, title)
    .replace("{channel}", channel)
    .replace("{duration}", duration)
    .replace("{transcript}", transcript.slice(0, 10_000))
    .replace("{lang}", langInstruction(lang));

  return callLLM(prompt, 1200);
}

// ─── Deep dive ────────────────────────────────────────────────────────────────

/**
 * Generate a comprehensive deep-dive analysis: context, arguments, evidence,
 * implications, gaps, and audience targeting.
 */
export async function generateDeepDive(
  title: string,
  channel: string,
  duration: string,
  transcript: string,
  lang: SupportedLang = "en",
): Promise<string | null> {
  const prompt = DEEPDIVE_PROMPT
    .replace("{title}", title)
    .replace("{channel}", channel)
    .replace("{duration}", duration)
    .replace("{transcript}", transcript.slice(0, 10_000))
    .replace("{lang}", langInstruction(lang));

  return callLLM(prompt, 2000);
}

// ─── Action points ────────────────────────────────────────────────────────────

/**
 * Extract concrete, actionable steps from the video transcript.
 * Organised into immediate / short-term / strategic / tools sections.
 */
export async function generateActionPoints(
  title: string,
  transcript: string,
  lang: SupportedLang = "en",
): Promise<string | null> {
  const prompt = ACTIONPOINTS_PROMPT
    .replace("{title}", title)
    .replace("{transcript}", transcript.slice(0, 10_000))
    .replace("{lang}", langInstruction(lang));

  return callLLM(prompt, 1500);
}

// ─── Legacy batch summary (channel scan / daily mode) ────────────────────────

/**
 * Generate an in-depth detailed summary (used by the batch/channel modes).
 */
export async function generateSummary(
  title: string,
  channel: string,
  duration: string,
  transcript: string,
): Promise<string | null> {
  const prompt = SUMMARY_PROMPT_TEMPLATE
    .replace("{title}", title)
    .replace("{channel}", channel)
    .replace("{duration}", duration)
    .replace("{transcript}", transcript.slice(0, 8_000));

  return callLLM(prompt, LLM_MAX_TOKENS);
}
