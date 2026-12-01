---
title: Update from GitHub releases; ask before every restart; link only on macOS
status: accepted
date: 2026-12-01
issue: none (phase 6, release)
---

## Context

The app ships as an AppImage and as an unsigned macOS app (ADR 0002). `electron-updater` can
download and install an update from GitHub releases. On macOS, it uses Squirrel.Mac, and
Squirrel.Mac refuses to apply an update to an app with no valid Apple signature.

## Decision

- The update channel is the published GitHub releases of this repository. A draft or a
  pre-release is never an update.
- **Linux AppImage:** `electron-updater` checks at start and once a day. It downloads in the
  background (`autoDownload`). It never installs on its own (`autoInstallOnAppQuit` is off). The app
  asks "Restart now / Later". The tray keeps a "Restart to update" item.
- **macOS:** the app reads `releases/latest` from the GitHub API and shows "A new version is out"
  with a link to the release page. It does not use `electron-updater` there, so no unsigned update
  can fail half way.
- **Other installs** (a dev run, the AUR package) do no check. `pacman` or the developer owns the
  files. The app finds an AppImage run by the `APPIMAGE` environment variable.
- A setting `updateChecks` (default on) turns the automatic checks off. **Check now** in Settings
  works when the switch is off, because the user asks for it.
- The app never installs, and never restarts, without a click of the user.
- A finished download stays until the restart. A later check, or a failed check, does not remove
  the "Restart to update" item.
- `quitAndInstall` starts the new AppImage before the old process quits. So the old process first
  stops the agent and releases the single-instance lock. Then the new process can take the lock.
- A pre-release version is never newer than a stable install, even when its number is higher.
- The update dialog has the Settings window as its parent, or no parent. The overlays are
  click-through and take no focus, so they cannot own a dialog.

## Consequences

- A user who turns the switch off keeps the app as it is, and can still check by hand.
- Each release must have the `latest-linux*.yml` files. The release workflow uploads them.
- When the owner signs the macOS app later, a new ADR can switch macOS to `electron-updater`.
- The background download uses data without a prior yes. This is the accepted cost of the
  download-then-ask flow, and the switch turns it off.

## Other options considered

- Install on the next quit. Rejected: it changes the app with no yes at the moment of the change.
- Use `electron-updater` on macOS. Rejected: Squirrel.Mac cannot update an unsigned app.
- Update the AUR install in the app. Rejected: it would fight `pacman`.
