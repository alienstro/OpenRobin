---
title: Release as an AppImage, an unsigned dmg and an AUR package, through a draft release
status: accepted
date: 2026-12-01
issue: none (phase 6, release)
---

## Context

Before this change, Linux users ran the app from source. Mac users got a `.dmg` only as a CI
artifact that expires. The owner decided to ship the Mac build with no Apple signature.

## Decision

- Linux ships as an AppImage for `x64` and `arm64`. The `arm64` build runs on a native Arm runner,
  because the native key-hook modules need no cross build there.
- Mac ships the existing unsigned `.dmg` for each architecture. The install docs tell the user to
  right-click **Open**. Signing and notarization stay out of scope.
- A `PKGBUILD` for the AUR package `openrobin-bin` unpacks the AppImage into `/opt/openrobin`.
  It needs no FUSE. The owner uploads it to the AUR after the first real release.
- A tag `v*` starts the release workflow. The workflow builds all files, makes `SHA256SUMS` and
  makes a **draft** release. A person reads the draft and publishes it. The workflow never
  publishes.
- The workflow takes the app version from the tag, so the tag and the file names always agree.
- A tag with a `-` (such as `v0.3.0-rc.1`) makes a **prerelease** draft. The updater reads only the
  latest release, so a prerelease must never become the latest one.
- The committed `PKGBUILD` keeps placeholder sums, so `makepkg` stops on it. For a stable tag, the
  workflow attaches a `PKGBUILD` with the real version and the real SHA-256 sums.
- The two browser extension zips (Chromium and Firefox) are release files.

## Consequences

- The first release needs one human action: press **Publish** on the draft.
- A run by hand (`workflow_dispatch`) builds the files and keeps them as run artifacts. It makes no
  release.
- An AUR install does not run as an AppImage. `pacman` updates it (see the auto-update ADR).
- The AppImage has no `.desktop` file for `dev.openrobin.OpenRobin`. On Wayland, the portal
  shortcut needs one: without it, the portal refuses the app. The AUR package installs it. AppImage
  users make the file by hand (docs/install.md). A test in a nested KWin showed both results.

## Other options considered

- `.deb`, `.rpm` and Flatpak. Rejected for now: each one adds a format to test, and the AppImage
  covers all distributions.
- Publish the release from the workflow. Rejected: a bad build would go public with no human check.
- A source-build AUR package (`openrobin`). Rejected: it needs the Electron build on the user's
  machine and is slow. A `-bin` package is the usual choice for an Electron app.
