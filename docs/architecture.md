# Architecture (phase 5a)

```
 hotkey / typed question ─► main/loop.ts
                                │
   mic ─► WAV ─► /audio/transcriptions ─┐   (typed text skips this step)
   capture each screen, JPEG ≤1568 px ──┤
                                        ▼
        /chat/completions (vision, stream: true) ─► text deltas
                                        │
                      shared/reply.ts: tags out, sentences + their tags
                                        │ one unit per sentence
                      main/speech.ts: /audio/speech per sentence (2 at a time)
                                        │ clips, in order
              overlay renderer: one AudioContext, gapless ─► "started" / "ended"
                                        │ on "started": caption + run the tags
        overlay: robin flight, ring / box / arrow / line      panel: suggestion pills
```

- `src/main/loop.ts`: the flow. A new key press, a typed question or tray › Stop aborts
  everything in flight (`AbortController`), stops the audio, and clears drawings, pills and the
  text box.
- `src/main/openrouter.ts`: the only code that talks to the network (no Electron imports).
  `chatStream` reads server-sent events (`src/shared/sse.ts`). The timeout counts the time
  without data, not the length of the reply.
- `src/shared/tags.ts`, `reply.ts`: pure and unit-tested. `TagStream` holds back a `[` only
  while it can still become a tag. `ReplyParser` cuts sentences and attaches tags to them. See
  [annotation-tags.md](annotation-tags.md).
- `src/shared/annotations.ts`, `pointing.ts`: map image pixels of each screen to the logical
  pixels of its display (scale and downscale in one ratio), and crop one display out of a
  desktop capture.
- `src/main/speech.ts`: asks for the voice of the next sentences while one plays, sends clips
  in order, and reports when the voice reaches each sentence. After a voice failure the text
  and the tags still run, without sound.
- `src/main/capture.ts`: one image per screen (up to 4). Spectacle on KDE; `desktopCapturer`
  elsewhere.
- `src/main/overlay.ts`: one click-through overlay per display. The primary one owns the mic
  and the audio. The robin shows on the display that holds the pointer.
- `src/main/panel.ts` + `src/renderer/panel.*`: a small separate window for the typed question
  and the pills. The overlay is click-through and cannot take focus, so it cannot do this. On
  Wayland the KWin script places the window and gives it focus (`/place` in `cursor.ts`). The
  pills window takes no focus, so its × and "Don't show these" buttons close it (ADR 0013).
- `src/main/key-trigger.ts`: double tap of Ctrl, Alt or Shift, or the user's own ask keys (ADR 0019) (optional `uiohook-napi`;
  X11 and macOS). On Wayland a second portal shortcut opens the box.
- `src/main/keystore.ts`: key storage, encrypted with the app's own key file (`src/main/file-cipher.ts`, ADR 0008). No OS keychain. The renderer never sees the key.
- Short-term memory: the last 3 text turns go with each request. A follow-up after 10 minutes
  idle, or tray › New conversation, starts fresh.
- `src/main/walk.ts` + `src/shared/walkthrough.ts`: the walkthrough. The state machine is pure.
  The runner takes a new screenshot for each step and asks for one sentence and one marker. The
  step card is the `walk` mode of the panel window. See [walkthrough.md](walkthrough.md).
- `src/main/tracker.ts` + `src/shared/locate.ts`, `pins.ts`: the screen watcher. It takes a small
  screenshot about every 1.5 s while a shape is pinned or a step shows, moves the pinned shapes,
  and infers the click on a step target. See [pinned-annotations.md](pinned-annotations.md).
- `src/main/memory-store.ts` + `src/shared/memory.ts`: long-term memory (`PROFILE.md` and
  `history.json`). `src/main/prompt.ts` builds the prompts, with the memory block. See
  [memory.md](memory.md).
- `src/main/onboarding.ts` + `src/renderer/onboarding.*`: the first-run tour.
- `src/renderer/tokens.css`: the Marker colours, fonts, radius and type scale for every window. Each
  window links it first. The fonts ship in `src/renderer/assets/fonts/`. See ADR 0006.
- `src/main/agent/` + `src/shared/agent-*.ts`: agent jobs. `job.ts` is the step loop (no Electron
  imports). `shared/agent-gate.ts` is the approval gate. `takeback.ts` and `shared/agent-watch.ts`
  stop a job on Esc or a mouse move. `input-portal.ts` (Wayland) and `input-nut.ts` (macOS, X11)
  are the two backends of one interface. `index.ts` ties them to the windows. See
  [agent.md](agent.md).
