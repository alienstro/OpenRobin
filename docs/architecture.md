# Architecture (phase 1 → phase 2)

```
 hotkey (portal / globalShortcut) ──► main ──► capture ──► PNG
 KWin script / Electron cursor ─────► main ──► overlay window ──► buddy
```

`src/main`: `overlay.ts` (window), `hotkey.ts`, `capture.ts`, `cursor.ts`, `index.ts` (wiring).
`src/renderer`: the overlay page. `src/preload`: a narrow `contextBridge` API (`src/shared/ipc.ts`).

## Phase 2 seams

- `onPtt(down)` in `src/main/index.ts` is where the loop starts: key down → capture + start mic,
  key up → stop mic → STT → Claude (screenshot + transcript) → TTS + point coordinates.
- Pointing: Claude returns coordinates in the screenshot's pixel space. Convert to overlay-local
  CSS px with `scaleFactor` (screenshots are physical px, the overlay is logical px) and send
  with `IPC.buddyMove`.
- Keys: **never ship API keys in the app.** Phase 2 adds a `src/main/api/` client that targets a
  configurable base URL: `http://localhost` dev server reading `.env`, or the production proxy
  (Cloudflare Worker holding the Anthropic / AssemblyAI / ElevenLabs keys, with per-install
  rate limiting). The app only ever sees the proxy URL.
