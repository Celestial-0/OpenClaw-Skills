/**
 * Transcript chunking + retrieval for Q&A grounding.
 *
 * Strategy:
 *   - Split transcript into overlapping windows (~800 chars each, 150 char overlap)
 *   - Score each chunk by term-frequency overlap with the question
 *   - Return top-N chunks to use as context for the LLM
 *
 * This keeps Q&A grounded (LLM only sees relevant sections) and avoids
 * exceeding token limits on long transcripts.
 */

// ─── Constants ────────────────────────────────────────────────────────────────

const CHUNK_SIZE = 800;     // chars per chunk
const CHUNK_OVERLAP = 150;  // overlap between adjacent chunks

// Common English stop-words excluded from scoring
const STOP_WORDS = new Set([
  "a", "an", "the", "is", "are", "was", "were", "be", "been", "being",
  "have", "has", "had", "do", "does", "did", "will", "would", "could",
  "should", "may", "might", "shall", "can", "need", "dare", "ought",
  "to", "of", "in", "on", "at", "by", "for", "with", "about", "against",
  "between", "into", "through", "during", "before", "after", "above",
  "below", "from", "up", "down", "out", "off", "over", "under", "again",
  "then", "once", "and", "or", "but", "if", "while", "as", "because",
  "that", "this", "these", "those", "it", "its", "he", "she", "they",
  "we", "i", "you", "me", "him", "her", "them", "us", "my", "your",
  "his", "our", "their", "what", "how", "why", "when", "where", "who",
  "which", "say", "said", "just", "also", "very", "so", "get", "got",
]);

// ─── Types ────────────────────────────────────────────────────────────────────

interface ScoredChunk {
  index: number;
  text: string;
  score: number;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Split transcript into overlapping chunks.
 * Tries to break at sentence boundaries ('. ') when possible.
 */
function chunkTranscript(transcript: string): ScoredChunk[] {
  const chunks: ScoredChunk[] = [];
  let i = 0;
  let index = 0;

  while (i < transcript.length) {
    let end = Math.min(i + CHUNK_SIZE, transcript.length);

    // Try to snap to sentence boundary within last 100 chars
    if (end < transcript.length) {
      const snap = transcript.lastIndexOf(". ", end);
      if (snap > i + CHUNK_SIZE - 100) end = snap + 2;
    }

    chunks.push({ index, text: transcript.slice(i, end), score: 0 });
    i += Math.max(1, end - i - CHUNK_OVERLAP);
    index++;
  }

  return chunks;
}

/**
 * Tokenize and filter a string to meaningful keywords.
 */
function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/\b[a-z]{3,}\b/g) ?? []).filter(
    (t) => !STOP_WORDS.has(t),
  );
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Retrieve the top N chunks most relevant to the question.
 * Chunks are ordered by their position in the transcript (preserves context flow).
 */
export function retrieveChunks(
  transcript: string,
  question: string,
  topN: number = 4,
): string[] {
  const chunks = chunkTranscript(transcript);
  const qTokens = tokenize(question);

  // If no meaningful question tokens, return first N chunks
  if (qTokens.length === 0) {
    return chunks.slice(0, topN).map((c) => c.text);
  }

  // Score each chunk by total term frequency of question tokens
  const scored = chunks.map((chunk) => {
    const lower = chunk.text.toLowerCase();
    let score = 0;
    for (const token of qTokens) {
      let pos = 0;
      while ((pos = lower.indexOf(token, pos)) !== -1) {
        score++;
        pos += token.length;
      }
    }
    return { ...chunk, score };
  });

  scored.sort((a, b) => b.score - a.score);

  // If all scores are 0, fall back to first N chunks (beginning of video)
  if (scored[0]!.score === 0) {
    return chunks.slice(0, topN).map((c) => c.text);
  }

  // Return top-N unique chunks, re-sorted by original index for readability
  const top = scored.slice(0, topN);
  top.sort((a, b) => a.index - b.index);
  return top.map((c) => c.text);
}
