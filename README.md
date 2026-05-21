# Jarvis

A voice-first AI desktop assistant with an Iron Man–style HUD overlay. Talk, dictate, or say **“hey jarvis”** — Jarvis listens, thinks with OpenAI, runs tools on your machine, and speaks back in a calm British neural voice.

![Jarvis MK I — fullscreen HUD overlay](docs/hud-mockup.png)

## Features

- **Fullscreen HUD + compact card** — Toggle with ⌘⇧H or the tray menu
- **Voice in / voice out** — Whisper STT, Edge Neural TTS (`en-GB-RyanNeural`), system `say` fallback
- **Offline wake word** — OpenWakeWord `hey jarvis` (no API key; models download once)
- **15 built-in tools** — Clipboard, screenshots → clipboard, Spotify, web search (Tavily), volume, apps, IP-based location, and more
- **Long-term memory** — SQLite + local embeddings; remembers preferences when you say “remember …”
- **Confirmation gate** — Destructive tools ask once (UI + spoken yes/no)
- **Privacy-minded HUD** — No public IP in the network panel; optional minimal UI (hide status text & transcript)

## Requirements

- **macOS** (primary target; Windows builds are configured but less tested)
- **Node.js 18+**
- **OpenAI API key** (chat + Whisper STT)
- Optional: **Tavily API key** for `web_search`
- Optional: **ElevenLabs** if you force `JARVIS_TTS_PROVIDER=elevenlabs`
- **Microphone** permission for dictation and wake word

## Setup

```bash
git clone https://github.com/justsubway/Jarvis.git
cd Jarvis
npm install
cp .env.example .env
```

Edit `.env` and set at least:

```env
OPENAI_API_KEY=your-key-here
```

Optional keys and overrides are documented in `.env.example`. **Never commit `.env`** — see [SECURITY.md](SECURITY.md).

### Run in development

```bash
npm run dev
```

If a previous dev session is stuck (menu bar icon but no window):

```bash
npm run dev:clean
```

First launch downloads wake-word ONNX models (~2.5 MB) to `~/Library/Application Support/jarvis/wake-models/`.

### Build installers

```bash
npm run build:mac   # .dmg in dist/
npm run build:win   # NSIS installer in dist/
```

## Hotkeys

| Key | Action |
| --- | --- |
| **⌘⇧Space** | Toggle overlay |
| **⌘⇧H** | Full HUD ↔ compact card |
| **⌘⇧L** | Open overlay + dictate |
| **Esc** | Stop dictation → stop TTS → dismiss overlay |
| **Enter** | Send message |
| **Shift+Enter** | New line in input |

## Tray menu

- **Listen for "hey jarvis"** — Toggle offline wake word
- **Silent mode** — Mute spoken replies
- **Show voice status text** — Listening / Speaking labels and live transcript (off = minimal HUD)
- **Layout** — Full HUD or compact

## Environment variables

| Variable | Purpose |
| --- | --- |
| `OPENAI_API_KEY` | Required — chat + Whisper |
| `OPENAI_MODEL` | Default `gpt-4.1-mini` |
| `TAVILY_API_KEY` | Web search tool |
| `JARVIS_TTS_PROVIDER` | `auto` \| `edge` \| `elevenlabs` \| `system` |
| `JARVIS_EDGE_VOICE` | e.g. `en-GB-RyanNeural` |
| `JARVIS_WAKE_THRESHOLD` | Wake-word sensitivity (default `0.5`) |

Full list: [.env.example](.env.example)

## Tech stack

- Electron 33, React 19, TypeScript, electron-vite, Tailwind
- OpenAI (GPT + Whisper), Tavily, msedge-tts
- better-sqlite3, @huggingface/transformers (local embeddings)
- OpenWakeWord ONNX + Picovoice PvRecorder

## Project layout

```
src/
├── main/       # Electron main: AI, tools, voice, memory, IPC
├── renderer/   # React HUD + overlay UI
├── preload/    # contextBridge API
└── shared/     # IPC types & channels
```

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Dev server + Electron |
| `npm run dev:clean` | Kill stale Electron, then dev |
| `npm run build` | Production build to `out/` |
| `npm run typecheck` | TypeScript check |

## Roadmap

- [x] HUD, voice, tools, memory, wake word, confirmations
- [ ] Settings panel
- [ ] More tools (filesystem, calendar, email, browser)

## License

Private / personal project — add a license file if you open-source it formally.

## Author

George Arabatzis ([@justsubway](https://github.com/justsubway))
