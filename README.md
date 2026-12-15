# OpenRobin

[![OpenRobin demo](docs/media/openrobin-demo.gif)](docs/media/openrobin-demo.mp4)

The GIF is a preview. Select it to watch the 41 s demo video (MP4, no audio). The source of the video is in `docs/video/`.

An AI buddy that lives next to your cursor, for Linux and macOS. Hold a hotkey and talk: it
looks at your screen, answers out loud and points at things. Inspired by
[farzaa/clicky](https://github.com/farzaa/clicky) (macOS-only), with its own name and look.

> **Status: phase 5a (agent jobs; the macOS build is not yet tested on a Mac).** Hold the hotkey (or type), and OpenRobin looks at all your screens,
> answers out loud while the text still streams in, and marks places with rings, boxes, arrows
> and lines. It can guide you step by step, keep its marks on their target while you scroll, and
> remember your preferences. Everything goes through [OpenRouter](https://openrouter.ai) with **your own API
> key** (no server in between). See [docs/platform-notes.md](docs/platform-notes.md) for what is
> verified where, and [docs/architecture.md](docs/architecture.md) for how it fits together.

![The OpenRobin overlay marks a field, a button, a word and a path on the screen](docs/shots/ui-annotations.png)

## How it works

Hold **Ctrl+Alt+Space** (on a Mac, **Ctrl+Option**) and talk. Change the keys in Settings ›
Talking (macOS and X11). On release: your speech is transcribed (OpenRouter
`/audio/transcriptions`), every screen is captured, and both go to a Claude vision model
(`/chat/completions`, streamed). The reply is spoken **sentence by sentence while it arrives**
(`/audio/speech`), shown in a caption bubble, and the robin and the overlay mark places as the
voice reaches them. Press the hotkey again while it talks: it stops at once and listens.

- **Tags.** The model puts `[POINT:x,y:label:screenN]`, `[RING]`, `[BOX]`, `[ARROW]`, `[LINE]`
  and `[SUGGEST:question]` in its text. See [docs/annotation-tags.md](docs/annotation-tags.md).
- **Several screens.** Each screen is sent as its own image. Screen 1 holds the pointer.
- **Typed question.** Tap **Ctrl twice** (Settings › Typing: Ctrl, Alt, Shift, your own keys or
  off) to open a text box next to the robin. On Wayland, apps get no global key events: use the portal
  shortcut **Ctrl+Alt+A** (rebind it in System Settings › Shortcuts) or the tray menu.
- **Follow-up pills.** After an answer, 2 or 3 short questions show next to the robin. A click
  asks one. × closes them, and "Don't show these" turns them off (Settings can turn them on again).
- **Walkthroughs.** For a "how do I ..." task with many steps, the robin shows one step at a time
  in a small card with **Next** and **Stop**. It looks at the screen again before each step. It
  moves on when you click the target, press **Next**, or say "next". See
  [docs/walkthrough.md](docs/walkthrough.md).
- **Pinned marks.** A ring or box stays on its target when the window scrolls or moves, and it
  fades when the target is gone. See [docs/pinned-annotations.md](docs/pinned-annotations.md).
- **Memory.** OpenRobin keeps short text notes: your preferences ("shorter answers", "simpler
  words", a language) and summaries of past chats. Never a screenshot. View, edit, clear or turn
  it off in Settings › Memory. See [docs/memory.md](docs/memory.md).
- **Agent jobs.** Ask for a task aloud ("close this window for me"), in Tray › Agent jobs… or with
  `/do …` in the typed box. OpenRobin looks at the screen, picks one action at a time, shows it next
  to the pointer and runs it only after you press **Allow once** or **Allow all for this job**, or say
  "allow" or "allow all" while you hold the hotkey. Esc, **Stop**,
  or a move of the mouse while it clicks or types stops it at once. There are caps for steps, tokens and cost. See
  [docs/agent.md](docs/agent.md).
- **Apps (MCP).** In Settings › Apps you add an MCP server (a command, or an address with OAuth or a
  token). The agent can call its tools. Each call shows the tool and all arguments,
  and needs your yes. You can trust the read-only marks of one server, and then its read-only tools
  run with no question. See
  [docs/mcp.md](docs/mcp.md).
- **Routines and morning suggestions.** Save a routine (a name, a prompt, a daily time or "on app
  start"). It runs as an agent job, so each action still needs your yes, and no answer counts as No.
  Once a day OpenRobin can also look at your screen and show up to 3 ideas as pills. You can turn
  that off in Settings. See [docs/routines.md](docs/routines.md).
- **Browser extension.** A Chromium and Firefox extension lets the agent read the page you look at
  with no question, and click, type and open addresses only after your yes. It connects through
  native messaging (a private file, no open port), needs a pairing code, and never reads or fills
  a password field. See [docs/browser-extension.md](docs/browser-extension.md).
- **Updates.** The Linux AppImage checks for a new version at start and once a day, loads it in the
  background and asks before it restarts. The Mac app has no Apple signature, so it only shows a
  link to the new release. Turn the checks off in Settings › Updates. See
  [docs/install.md](docs/install.md#updates).
- **Languages.** Every text is in a message catalog. English ships first. Choose the language in
  Settings › Language (the voice answer follows it). To add a language, read
  [docs/translating.md](docs/translating.md).
- **First-run tour.** On the first start a short tour checks the key, the microphone, screen
  capture and the shortcuts, and asks a demo question. Skip it any time. Tray › Welcome tour…
  opens it again.

Defaults (all configurable in Settings): `anthropic/claude-sonnet-5.5` to see and answer,
`openai/gpt-4o-mini-transcribe` to hear, `hexgrad/kokoro-82m` (voice `af_heart`) to speak.

## Install

Download the files from the [releases page](https://github.com/alienstro/OpenRobin/releases): a Linux
AppImage (`x86_64`, `arm64`) and a macOS `.dmg` (Apple Silicon, Intel). The Mac app has no Apple
signature, so right-click **OpenRobin** and choose **Open** on the first start. Full steps for
Linux, Arch (AUR), macOS and the browser extension: [docs/install.md](docs/install.md).

**Unverified:** nobody has run the macOS build on a Mac yet.

Each new Mac build has a new ad-hoc signature. macOS can then forget the permissions, so allow them
again after an update. A signed build later will fix this.

## Stack

Electron + TypeScript ([electron-vite](https://electron-vite.org)), OpenRouter for all AI.
Your key is pasted in Settings and stored encrypted (AES-256-GCM) in the app data folder, with a key
file that only your user account can read. OpenRobin never uses the OS keychain, so no system prompt
appears. The key never leaves the main process and is only sent to openrouter.ai.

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

On first run the welcome tour opens: paste your OpenRouter key (get one at
[openrouter.ai/keys](https://openrouter.ai/keys)), press **Test key**, and follow the steps. Pick
models later in Settings (tray icon). The tray also reopens the tour. Screenshots are processed in memory/temp and deleted right away.

### Dev switches

| Env var                       | Effect                                                             |
| ----------------------------- | ------------------------------------------------------------------ |
| `OPENROUTER_API_KEY`          | Dev: use this key (or put it in a git-ignored `.env`)              |
| `OPENROBIN_OPENROUTER_URL`    | Dev: API base URL, e.g. the mock server below                      |
| `OPENROBIN_HUD=1`             | Show the debug HUD (top-right)                                     |
| `OPENROBIN_OPEN_SETTINGS=1`   | Open Settings on start                                             |
| `OPENROBIN_OPEN_ONBOARDING=1` | Open the welcome tour on start                                     |
| `OPENROBIN_OPEN_JOBS=1`       | Open the agent jobs window on start                                |
| `OPENROBIN_DATA_DIR=<dir>`    | Dev: keep settings, key file and memory in this folder             |
| `OPENROBIN_DEBUG_TRACKER=1`   | Log the match score of each pinned shape                           |
| `OPENROBIN_SUMMARY_IDLE_MS`   | Dev: wait this long (ms) before a memory note is written           |
| `OPENROBIN_FAKE_MIC=<wav>`    | Use this WAV instead of the microphone                             |
| `OPENROBIN_ASK_FILE=<file>`   | With debug signals: `SIGCONT` asks the text of this file           |
| `OPENROBIN_DEBUG_SIGNALS=1`   | `SIGUSR2` = key down, `SIGHUP` = key up, `SIGWINCH` = open the box |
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

## Test in a private desktop

`scripts/nested-kwin.sh` starts a nested KDE session (virtual KWin, its own D-Bus) with a
terminal that prints lines, and runs the built app in it. You can drive it with a command pipe
and take Spectacle shots, with no private content on the screen and with no real session needed.
`scripts/cdp.mjs` clicks and screenshots the windows of the app through the Chromium debug port.
Details: [docs/platform-notes.md](docs/platform-notes.md#phase-3-walkthroughs-pins-memory-tour).

## Secrets

Users paste their key in Settings. For local dev, copy `.env.example` to `.env` (git-ignored).
Never commit keys.

## License

MIT, see [LICENSE](LICENSE).
