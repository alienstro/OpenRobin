# openrobin

An AI buddy that lives next to your cursor, for Linux and macOS. Hold a hotkey and talk: it
looks at your screen, answers out loud and points at things. Inspired by
[farzaa/clicky](https://github.com/farzaa/clicky) (macOS-only), with its own name and look.

> **Status: phase 1 (skeleton).** The overlay, push-to-talk hotkey, screen capture and cursor
> tracking are proven on KDE Plasma 6 / Wayland. There is no AI or voice yet (phase 2).
> See [docs/platform-notes.md](docs/platform-notes.md) for what works and what doesn't.

![overlay](docs/shots/overlay-listening.png)

## Stack

Electron + TypeScript ([electron-vite](https://electron-vite.org)). Planned cloud APIs: Claude
(vision, answer, pointing), AssemblyAI (speech-to-text), ElevenLabs (voice). Public builds
never contain API keys: they will talk to a small proxy (e.g. a Cloudflare Worker) that holds
them. See [docs/architecture.md](docs/architecture.md).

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

When running you should see a small orange buddy next to the mouse pointer, a debug HUD in the
top-right corner, and the buddy turns green and grows while the hotkey is held. Each key-down
also saves a full-screen PNG to `~/.config/openrobin/captures/`.

### Dev switches

| Env var                       | Effect                                                            |
| ----------------------------- | ----------------------------------------------------------------- |
| `OPENROBIN_NO_KWIN=1`         | Skip the KWin helper script (buddy parks in a corner, not pinned) |
| `OPENROBIN_CAPTURE=electron`  | Use Electron `desktopCapturer` instead of Spectacle on KDE        |
| `OPENROBIN_SELFSHOT=<prefix>` | Render the overlay alone to `<prefix>-{idle,listening}.png`, exit |

## Checks

```sh
npm run check   # eslint + tsc (node + web) + prettier
npm run build
```

## Secrets

Copy `.env.example` to `.env` for local dev (phase 2). `.env` is git-ignored. Never commit keys.

## License

MIT, see [LICENSE](LICENSE).
