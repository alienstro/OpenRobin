---
title: The macOS hotkey fallback is a toggle
status: accepted
date: 2026-12-09
issue: none
---

## Context

Without the Accessibility permission, macOS push-to-talk uses Electron `globalShortcut` for
Ctrl+Option+Space (the default; the user can choose other keys, ADR 0019). `globalShortcut` fires on key down only. The fallback guessed the release:
600 ms with no repeat meant "up". X11 repeats a held key, so the guess works there. macOS sends
no repeat, so the recording stopped 600 ms after each press, while the user still held the keys.

## Decision

- On macOS, the fallback is a toggle. The first press starts the recording. The next press sends
  the question.
- Other platforms keep the 600 ms release guess.
- The main process sends a `hotkeyToggle` flag to the overlay, the tour and Settings. In toggle
  mode they tell the user to press, then press again, and to allow Accessibility for hold.
- Texts that fit both modes say "use the shortcut", not "hold the shortcut".
- With Accessibility, the key hook stays the main path: hold the push-to-talk keys (key down and
  key up). The default is Ctrl+Option, and the user can choose other keys (ADR 0019).

## Consequences

- A user without Accessibility can ask a question of any length.
- The toggle keeps its own state. If a recording stops by itself, the next press only resets the
  toggle, and the user must press one more time.

## Other options considered

- Keep the 600 ms guess and change only the hint text. Rejected: the fallback still cut off each
  question.
- Read the key state with a native addon. Rejected: a new native dependency to build and sign for
  a fallback path.
