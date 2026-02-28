# YouTube Summarizer — OpenClaw Skill

> Summarize any YouTube video, run Q&A grounded in its transcript, produce deep-dive analyses, or extract action items — in **any language**.

Transcripts are fetched via a 3-method pipeline (Innertube → youtube-transcript → yt-dlp) and the LLM automatically handles whatever language the video is in. Pass `--lang <code>` to force a specific output language, or leave it as `auto` (default) to respond in the video's own language.

## Invocation

```
bun run youtube [flags]
```

## Modes

| Mode | Flag | Description |
|---|---|---|
| `summary` | `--mode summary` _(default)_ | Structured 5-section summary with timestamps and core takeaway |
| `qa` | `--mode qa --question "..."` | Grounded Q&A — answers sourced strictly from the transcript |
| `deepdive` | `--mode deepdive` | 6-section analysis: context, arguments, evidence, implications, gaps, audience |
| `actionpoints` | `--mode actionpoints` | Immediate, short-term, and strategic action items from the video |

## Quick Examples

```bash
# Summarize (auto-detects language, responds in it)
bun run youtube --url "https://youtube.com/watch?v=VIDEO_ID"

# Force output in a specific language (any BCP-47 code)
bun run youtube --url "https://youtube.com/watch?v=VIDEO_ID" --lang hi
bun run youtube --url "https://youtube.com/watch?v=VIDEO_ID" --lang zh
bun run youtube --url "https://youtube.com/watch?v=VIDEO_ID" --lang ja

# Grounded Q&A
bun run youtube --url "https://youtube.com/watch?v=VIDEO_ID" \
  --mode qa --question "What does he say about pricing?"

# Deep-dive analysis
bun run youtube --url "https://youtube.com/watch?v=VIDEO_ID" --mode deepdive

# Extract action points
bun run youtube --url "https://youtube.com/watch?v=VIDEO_ID" --mode actionpoints

# Scan a channel for the last 24 hours of videos
bun run youtube --channel "@lexfridman" --hours 24

# Daily batch from a config file
bun run youtube --config ./config/channels.json --daily
```

## All Flags

| Flag | Default | Description |
|---|---|---|
| `--url <url>` | — | YouTube video URL |
| `--video-id <id>` | — | Use video ID directly (uses cache if available) |
| `--mode <mode>` | `summary` | `summary` \| `qa` \| `deepdive` \| `actionpoints` |
| `--question <text>` | — | Required for `--mode qa` |
| `--lang <code>` | `auto` | Any BCP-47 code (`en`, `hi`, `zh`, `ja`, `es`, …) or `auto` |
| `--channel <id>` | — | Channel ID, `@handle`, or full URL |
| `--config <path>` | — | Path to `channels.json` for batch mode |
| `--daily` | — | Batch mode — requires `--config` |
| `--hours <n>` | `24` | Look-back window for channel scans |
| `--cache-dir <path>` | `~/.openclaw/cache/youtube` | Transcript cache location |
| `--output <path>` | `./output/youtube_summary.json` | Output JSON file |

## Output

All output is written to `--output` as JSON.

Single-video modes:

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

`--mode qa`:

```json
{
  "mode": "qa",
  "video_id": "dQw4w9WgXcQ",
  "title": "Video Title",
  "question": "What did he say about pricing?",
  "answer": "According to the transcript, he says...",
  "grounded": true,
  "lang": "auto"
}
```

## Requirements

- **Bun ≥ 1.3** — [https://bun.sh](https://bun.sh)
- **yt-dlp** in `PATH` — [https://github.com/yt-dlp/yt-dlp](https://github.com/yt-dlp/yt-dlp)
- **OpenClaw LLM gateway** running at `http://localhost:3000`
- **`~/.openclaw/openclaw.json`** containing:
  ```json
  { "gateway": { "auth": { "token": "YOUR_TOKEN" } } }
  ```

## Setup

```bash
# Install yt-dlp (Linux/macOS)
sudo curl -L https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp \
  -o /usr/local/bin/yt-dlp && sudo chmod +x /usr/local/bin/yt-dlp

# Install JS dependencies
bun install

# Run in watch mode during development
bun run youtube:dev --url "https://youtube.com/watch?v=VIDEO_ID"
```
