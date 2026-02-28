import {
  getOpenclawToken,
  langInstruction,
  LLM_ENDPOINT,
  LLM_MODEL,
  LLM_TIMEOUT_MS,
  QA_PROMPT,
} from "./config.ts";
import { retrieveChunks } from "./chunks.ts";
import type { QAResult, SupportedLang } from "./types.ts";

// ─── Internal ─────────────────────────────────────────────────────────────────

interface ChatCompletionResponse {
  choices: Array<{ message: { content: string } }>;
}

const NOT_FOUND_MARKER = "This topic is not covered in the video.";

async function callLLM(prompt: string, maxTokens: number = 800): Promise<string | null> {
  const token = getOpenclawToken();
  if (!token) return null;

  try {
    const res = await fetch(LLM_ENDPOINT, {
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

    if (!res.ok) return null;
    const body = (await res.json()) as ChatCompletionResponse;
    return body.choices?.[0]?.message?.content?.trim() ?? null;
  } catch {
    return null;
  }
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Answer a question grounded strictly in the video transcript.
 *
 * Uses chunk-based retrieval to find the most relevant sections,
 * then passes only those sections to the LLM with strict grounding rules.
 *
 * @param videoId    - Video ID (for result metadata)
 * @param title      - Video title
 * @param transcript - Full transcript text
 * @param question   - User's question
 * @param lang       - Output language (default: English)
 */
export async function answerQuestion(
  videoId: string,
  title: string,
  transcript: string,
  question: string,
  lang: SupportedLang = "en",
): Promise<QAResult> {
  const token = getOpenclawToken();

  if (!token) {
    return {
      mode: "qa",
      video_id: videoId,
      title,
      question,
      answer: "⚠️ No OpenClaw token found in ~/.openclaw/openclaw.json",
      grounded: false,
      lang,
    };
  }

  // Retrieve the most relevant chunks for this question
  const chunks = retrieveChunks(transcript, question, 4);
  const context = chunks.join("\n\n---\n\n");

  const prompt = QA_PROMPT
    .replace("{title}", title)
    .replace("{context}", context)
    .replace("{question}", question)
    .replace("{lang}", langInstruction(lang));

  const answer = await callLLM(prompt, 800);

  if (!answer) {
    return {
      mode: "qa",
      video_id: videoId,
      title,
      question,
      answer: "⚠️ LLM call failed. Check your OpenClaw token and gateway.",
      grounded: false,
      lang,
    };
  }

  const grounded = answer.trim() !== NOT_FOUND_MARKER;

  return {
    mode: "qa",
    video_id: videoId,
    title,
    question,
    answer,
    grounded,
    lang,
  };
}
