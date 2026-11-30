# Architecture (phase 2)

```
 hotkey (portal / globalShortcut) ─► main/loop.ts ─► overlay (mic record, bubble, point, audio)
                                          │
        stop mic ──► WAV ─┬─► OpenRouter /audio/transcriptions ─► transcript ─┐
        capture (Spectacle) ─► crop primary, downscale ≤1568px, JPEG ─────────┤
                                                                              ▼
                              OpenRouter /chat/completions (vision, JSON schema) ─► {answer, point, label}
                                                                              │
              /audio/speech ─► mp3 ─► overlay plays it    point ─► mapToOverlay ─► buddy flies
```

- `src/main/loop.ts`: the state machine (key down → record; key up → STT ‖ capture → chat →
  speak + point). A new key press aborts everything in flight (`AbortController`) and stops audio.
- `src/main/openrouter.ts`: the only code that talks to the network. No Electron imports; the key
  is a callback and only ever goes into the `Authorization` header. Errors become `AppError`
  kinds (`no-key`, `bad-key` 401, `no-credits` 402, `rate-limit` 429, `network`, …) that the UI
  turns into one actionable line (`src/shared/errors.ts`).
- `src/main/keystore.ts`: key storage via `safeStorage` (OS keychain). Refuses the weak
  `basic_text` backend. The renderer never sees the key, only "set / not set".
- `src/shared/pointing.ts`: pure, unit-tested: tolerant reply parser, `fitSize`, `mapToOverlay`
  (screenshot px → logical overlay px by ratio, so HiDPI and downscaling are one step) and
  `primaryCropRect` (multi-monitor captures).
- Overlay renderer (`src/renderer/overlay.ts`, `mic.ts`): records 16 kHz mono WAV (Web Audio),
  plays mp3 (`decodeAudioData`), draws the robin, rings, mic bars, caption bubble, trail and
  target ring. Settings is a second page (`settings.html`) behind the same preload; the main
  process only honours settings/key IPC from the settings window.
- Memory: the last 3 text turns are sent with each request; a follow-up after 10 minutes idle (or
  tray › New conversation) starts fresh.

## Not in phase 2 (ideas)

Streaming answers with sentence-by-sentence speech, several annotation tags per answer (ring,
box, arrow, line), per-monitor screenshots, typed-input box, follow-up suggestion pills.
