# OpenClaw Skills

A growing collection of AI-powered CLI skills built on the [OpenClaw](https://openclaw.dev) LLM gateway. Each skill lives in its own folder under `src/` and runs independently with [Bun](https://bun.sh).

---

## Repository Structure

```
openclaw-skills/
├── index.ts                      ← entry point (delegates to the active skill)
├── package.json
├── tsconfig.json
├── config/
│   └── channels.example.json     ← sample channel config for batch mode
├── output/                       ← generated JSON output (git-ignored)
└── src/
    └── youtube/                  ← YouTube Summarizer skill
        ├── cli.ts                ← argument parsing & orchestration
        ├── config.ts             ← constants, prompts, LLM settings
        ├── types.ts              ← TypeScript interfaces
        ├── client.ts             ← youtubei.js Innertube singleton
        ├── youtube.ts            ← channel listing & video metadata
        ├── transcript.ts         ← 3-method transcript pipeline
        ├── cache.ts              ← disk-based JSON cache
        ├── chunks.ts             ← TF-IDF retrieval for Q&A grounding
        ├── llm.ts                ← LLM wrappers (summary / deepdive / actions)
        └── qa.ts                 ← grounded Q&A over transcripts
```

> **Adding a new skill?** Create `src/<skill-name>/` with its own `cli.ts` exporting `main()`, then point `index.ts` at it.

---

## Prerequisites

| Requirement | How to install |
|---|---|
| [Bun](https://bun.sh) ≥ 1.3 | `curl -fsSL https://bun.sh/install \| bash` |
| [yt-dlp](https://github.com/yt-dlp/yt-dlp) | See below |
| OpenClaw LLM gateway | Running at `http://localhost:3000` |
| `~/.openclaw/openclaw.json` | Auth token file (see below) |

### Installing yt-dlp

**Linux / macOS (recommended)**
```bash
sudo curl -L https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp \
  -o /usr/local/bin/yt-dlp && sudo chmod +x /usr/local/bin/yt-dlp
# or via pip:
pip install -U yt-dlp
```

**Windows**
```powershell
# via pip (if Python is installed):
pip install -U yt-dlp
# or download the .exe from https://github.com/yt-dlp/yt-dlp/releases and add to PATH
```

### Auth token file

Create `~/.openclaw/openclaw.json`:

```json
{
  "gateway": {
    "auth": {
      "token": "YOUR_TOKEN_HERE"
    }
  }
}
```

---

## Skills

### YouTube Summarizer (`src/youtube/`)

Summarize any YouTube video, run grounded Q&A, produce deep-dive analyses, or extract action items — **in any language**. The transcript pipeline auto-detects the video's native language (English, Hindi, Japanese, Spanish, etc.) and the LLM responds accordingly.

#### Install

```bash
git clone https://github.com/YOUR_USERNAME/openclaw-skills.git
cd openclaw-skills
bun install
```

#### Quick start

```bash
# Structured summary — auto-detects transcript language, responds in it
bun run youtube --url "https://youtube.com/watch?v=VIDEO_ID"

# Force output language
bun run youtube --url "https://youtube.com/watch?v=VIDEO_ID" --lang hi
bun run youtube --url "https://youtube.com/watch?v=VIDEO_ID" --lang zh

# Grounded Q&A
bun run youtube --url "https://youtube.com/watch?v=VIDEO_ID" \
  --mode qa --question "What does he say about pricing?"

# Deep-dive analysis
bun run youtube --url "https://youtube.com/watch?v=VIDEO_ID" --mode deepdive

# Extract action items
bun run youtube --url "https://youtube.com/watch?v=VIDEO_ID" --mode actionpoints

# Scan a channel for videos from the last 24 hours
bun run youtube --channel "@lexfridman" --hours 24

# Daily batch from a config file
bun run youtube --config ./config/channels.json --daily

# Watch mode (auto-restart on file changes)
bun run youtube:dev --url "https://youtube.com/watch?v=VIDEO_ID"
```

#### Modes

| Mode | Flag | Description |
|---|---|---|
| `summary` | `--mode summary` _(default)_ | Structured 5-section summary with key timestamps and core takeaway |
| `qa` | `--mode qa --question "..."` | Grounded Q&A — answers are strictly sourced from the transcript |
| `deepdive` | `--mode deepdive` | 6-section analysis: context, arguments, evidence, implications, gaps, audience |
| `actionpoints` | `--mode actionpoints` | Immediate, short-term, and strategic actions extracted from the video |

#### All flags

| Flag | Default | Description |
|---|---|---|
| `--url <url>` | — | YouTube video URL |
| `--video-id <id>` | — | Use video ID directly (uses cache if available) |
| `--mode <mode>` | `summary` | `summary` \| `qa` \| `deepdive` \| `actionpoints` |
| `--question <text>` | — | Required when `--mode qa` |
| `--lang <code>` | `auto` | Any [BCP-47](https://www.iana.org/assignments/language-subtag-registry) code (`en`, `hi`, `zh`, `ja`, `es`, …) or `auto` |
| `--channel <id>` | — | Channel ID, `@handle`, or full channel URL |
| `--config <path>` | — | Path to `channels.json` for batch mode |
| `--daily` | — | Batch mode (requires `--config`) |
| `--hours <n>` | `24` | Look-back window in hours for channel scans |
| `--cache-dir <path>` | `~/.openclaw/cache/youtube` | Transcript cache directory |
| `--output <path>` | `./output/youtube_summary.json` | Output JSON path |

> **`--lang auto` (default):** The LLM reads the transcript in whatever language it is and responds in that same language — no manual language selection needed.

#### How transcript fetching works

The pipeline tries three methods in order, falling back automatically:

1. **Innertube** — youtubei.js official transcript panel API
2. **youtube-transcript** — HTML scrape of caption tracks
3. **yt-dlp** — downloads auto-generated subtitles; detects the video's native language from metadata so it never requests translated tracks (avoids rate-limits)

Videos shorter than 5 minutes (YouTube Shorts) are skipped automatically.

#### Channel config (batch mode)

Copy `config/channels.example.json` → `config/channels.json` and edit:

```json
{
  "channels": [
    { "name": "Lex Fridman", "id": "UCSHZKyawb77ixDdsGog4iWA" },
    { "name": "Two Minute Papers", "url": "https://www.youtube.com/@TwoMinutePapers" }
  ],
  "hours_lookback": 24,
  "max_videos_per_channel": 5
}
```

#### Output format

All modes write JSON to `--output`. Single-video example:

```json
{
  "mode": "summary",
  "video_id": "dQw4w9WgXcQ",
  "title": "Video Title",
  "channel": "Channel Name",
  "duration": "12:34",
  "url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
  "lang": "auto",
  "output": "...markdown summary...",
  "has_transcript": true,
  "cached": false
}
```

Q&A mode:

```json
{
  "mode": "qa",
  "video_id": "dQw4w9WgXcQ",
  "title": "Video Title",
  "question": "What does he say about X?",
  "answer": "According to the transcript, he says...",
  "grounded": true,
  "lang": "auto"
}
```

#### Optional: Cloudflare Workers proxy

If you hit caption rate-limits, set `YOUTUBE_CF_PROXY` to a proxy URL:

```bash
YOUTUBE_CF_PROXY="https://my-proxy.workers.dev/?url=" \
  bun run youtube --url "https://youtube.com/watch?v=VIDEO_ID"
```

---

## Adding a new skill

1. Create `src/<skill-name>/` containing at minimum:
   - `cli.ts` — exports `async function main(): Promise<void>` and guards with `if (import.meta.main) { await main(); }`
   - `config.ts` — skill-specific constants and LLM prompts
   - `types.ts` — TypeScript interfaces
2. Add required packages: `bun add <pkg>`
3. Update `index.ts` to import from `./src/<skill-name>/cli.ts`
4. Add a `"<skill>"` script to `package.json`
5. Document your skill in this README under **Skills**

---

## License

MIT
