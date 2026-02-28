/**
 * Shared youtubei.js Innertube singleton.
 * Imported by both youtube.ts and transcript.ts so only one session is created per run.
 */
import { Innertube, Log } from "youtubei.js";

// Suppress noisy parser warnings (type-mismatch / unknown node warnings).
// The library still works correctly — these are non-fatal parse events.
Log.setLevel(Log.Level.ERROR);

let _instance: Awaited<ReturnType<typeof Innertube.create>> | null = null;

export async function getInnertube() {
  if (!_instance) {
    _instance = await Innertube.create();
  }
  return _instance;
}
