# Contributing to OpenRobin

Thank you for your help. This file tells you how to run, test and change OpenRobin.

- Read [docs/architecture.md](docs/architecture.md) before you change the code, and the ADRs in
  [docs/adr/](docs/adr/) of the area that you change.
- Run `npm run check` before each pull request. CI runs the same checks on Linux and macOS.
- Tests stay offline. Use the mock server below, never a real key.
- Never commit a key. See [Secrets](#secrets).

## Stack

Electron + TypeScript ([electron-vite](https://electron-vite.org)), OpenRouter for all AI.
Your key is pasted in Settings and stored encrypted (AES-256-GCM) in the app data folder, with a key
file that only your user account can read. OpenRobin never uses the OS keychain, so no system prompt
appears. The key never leaves the main process and is only sent to openrouter.ai.

## Run it from source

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
