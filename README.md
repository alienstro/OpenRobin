# OpenRobin

An AI buddy that lives next to your cursor, for Linux and macOS. Hold a hotkey and talk: it
looks at your screen, answers out loud and points at things. Inspired by
[farzaa/clicky](https://github.com/farzaa/clicky) (macOS-only), with its own name and look.

> **Status: phase 2 (voice + AI loop).** Hold the hotkey, ask out loud, OpenRobin looks at your
> screen, answers in a voice and points at things. Everything goes through
> [OpenRouter](https://openrouter.ai) with **your own API key** (no server in between).
> See [docs/platform-notes.md](docs/platform-notes.md) for what is verified where, and
> [docs/architecture.md](docs/architecture.md) for how it fits together.

![overlay](docs/shots/overlay-listening.png)

## How it works

Hold **Ctrl+Alt+Space** and talk. On release: your speech is transcribed (OpenRouter
`/audio/transcriptions`), a screenshot is taken, both go to a Claude vision model
(`/chat/completions`, structured JSON: answer + optional point), the answer is spoken
(`/audio/speech`) and shown in a caption bubble, and the robin flies to whatever it points at.

Defaults (all configurable in Settings): `anthropic/claude-sonnet-5.5` to see and answer,
`openai/gpt-4o-mini-transcribe` to hear, `hexgrad/kokoro-82m` (voice `af_heart`) to speak.

## Stack

Electron + TypeScript ([electron-vite](https://electron-vite.org)), OpenRouter for all AI.
Your key is pasted in Settings and stored with Electron `safeStorage` (KWallet / GNOME libsecret /
macOS Keychain); it never leaves the main process and is only sent to openrouter.ai. If no OS
keychain is available the app refuses to store it (set `OPENROUTER_API_KEY` instead).

## Run it

Needs Node 22+.

```sh
npm install
npm run dev          # native Wayland on Wayland sessions (Electron's default)
npm run dev:x11      # force XWayland / X11, for comparison
```

### KDE Plasma 6 / Wayland (one-time setup)

```sh
scripts/install-desktop-entry.sh
```

This installs `dev.openrobin.OpenRobin.desktop`, which lets xdg-desktop-portal identify the dev
build so the GlobalShortcuts portal accepts it. The default push-to-talk key is
**Ctrl+Alt+Space** (hold). If another app owns it, rebind it in System Settings > Shortcuts >
openrobin.

On first run the Settings window opens: paste your OpenRouter key (get one at
[openrouter.ai/keys](https://openrouter.ai/keys)), press **Test key**, pick models, **Save**. The
tray icon reopens Settings later. Screenshots are processed in memory/temp and deleted right away.

### Dev switches

| Env var                       | Effect                                                             |
| ----------------------------- | ------------------------------------------------------------------ |
| `OPENROUTER_API_KEY`          | Dev: use this key (or put it in a git-ignored `.env`)              |
| `OPENROBIN_OPENROUTER_URL`    | Dev: API base URL, e.g. the mock server below                      |
| `OPENROBIN_HUD=1`             | Show the debug HUD (top-right)                                     |
| `OPENROBIN_OPEN_SETTINGS=1`   | Open Settings on start                                             |
| `OPENROBIN_FAKE_MIC=<wav>`    | Use this WAV instead of the microphone                             |
| `OPENROBIN_DEBUG_SIGNALS=1`   | `SIGUSR2` = key down, `SIGHUP` = key up (drive the loop by script) |
| `OPENROBIN_KEEP_CAPTURES=1`   | Keep screenshots in `~/.config/openrobin/captures/`                |
| `OPENROBIN_NO_KWIN=1`         | Skip the KWin helper script (buddy parks in a corner, not pinned)  |
| `OPENROBIN_CAPTURE=electron`  | Use Electron `desktopCapturer` instead of Spectacle on KDE         |
| `OPENROBIN_SELFSHOT=<prefix>` | Render the overlay alone to `<prefix>-{idle,listening}.png`, exit  |

## Checks

```sh
npm run check   # eslint + tsc (node + web) + prettier + unit tests (vitest)
npm test        # unit tests only
npm run build
```

## Try it without spending credits

```sh
node scripts/mock-openrouter.mjs   # fake OpenRouter on :8787 (needs ffmpeg for a beep)
OPENROBIN_OPENROUTER_URL=http://127.0.0.1:8787/api/v1 OPENROUTER_API_KEY=mock npm run dev
```

## Secrets

Users paste their key in Settings. For local dev, copy `.env.example` to `.env` (git-ignored).
Never commit keys.

## License

MIT, see [LICENSE](LICENSE).
