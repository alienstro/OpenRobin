---
title: The user chooses the push-to-talk and ask-box keys, stored as key names
status: accepted
date: 2026-12-15
issue: '#60'
---

## Context

On macOS and on Linux X11, push-to-talk used fixed keys: hold Control+Option with the key hook,
and Control+Alt+Space with the `globalShortcut` fallback. The ask box opened only with a double
tap of Ctrl, Alt or Shift. A user with a clash in another app had to quit OpenRobin. Three parts
need the same chord: the key hook (uiohook key codes), `globalShortcut` (an Electron accelerator)
and the labels in the overlay, the tour and Settings.

## Decision

- The settings file stores each chord as a list of key names in Electron accelerator spelling:
  `pttKeys` and `askKeys`, for example `["Control", "Shift", "K"]`. One table in
  `src/shared/chord.ts` gives the uiohook groups, the accelerator and the label of each name.
- An empty list means the default: Control+Option for the macOS key hook, Control+Alt+Space for
  `globalShortcut`, and Control+Alt+A for the ask box. "Reset to default" stores an empty list.
- The names are Control, Alt, Shift, Super (Cmd on a Mac), A to Z, 0 to 9, Space and F1 to F12.
  A chord has 1 to 3 keys and at least one modifier. A chord with Escape is refused, because
  Escape stops the agent. Push-to-talk and the ask box cannot use the same chord.
- Only the macOS key hook takes a modifier-only chord, such as Control+Shift. `globalShortcut`
  needs a non-modifier key. When the fallback runs with a stored modifier-only chord, it uses
  Control+Alt+Space, and the labels show the keys that are really bound.
- A bad stored value falls back to the default at load. The settings store writes a log line.
- The ask box has a new `typedTrigger` value, `custom`. It binds `askKeys` with `globalShortcut`,
  so it works without Accessibility. The double-tap triggers stay.
- Save binds the new keys at once. The old keys go first. When the OS refuses a chord, the app
  binds the old keys again, keeps them in the file, saves the other settings, and shows an error.
  The main process checks the chords again before it binds them.
- While the key recorder is open, the main process lets the shortcut keys go. A bound key never
  reaches the window, so the user could not record it.
- Wayland does not change: the portal owns the keys, and Settings shows no recorder there.

## Consequences

- A hand-edited file cannot make the key hook and `globalShortcut` disagree, because both come
  from one list.
- The key hook does not swallow keys. A letter in a hook chord, such as K in Control+Shift+K,
  also reaches the focused app. `globalShortcut` swallows its keys.
- The double-tap listener also reports the clicks for the walkthrough. With `custom` or `off`,
  that listener does not run.

## Other options considered

- Store the uiohook groups and an accelerator string side by side, as the issue proposed.
  Rejected: the two values can disagree, and each needs its own check.
- A free-text accelerator field. Rejected: users mistype the Electron format, and the field cannot
  express a modifier-only hold chord.
- Accept a modifier-only chord on the fallback path. Rejected: `globalShortcut` cannot register it.
