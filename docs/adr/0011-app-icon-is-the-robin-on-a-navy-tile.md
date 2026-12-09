---
title: The app icon is the robin on a Marker navy tile, as a plain PNG
status: accepted
date: 2026-12-09
issue: '#40'
---

## Context

`build/icon.png` was the robin drawing on a transparent 512 px canvas, with no tile. macOS 26 puts
such an icon in a gray tile and makes the robin small. Users find OpenRobin by its icon in
Spotlight, Finder and the Screen Recording list (#23, #26), so the icon must be clear there.

macOS 26 also reads an Icon Composer `.icon` file for the Liquid Glass look. That file needs Xcode
and a newer electron-builder.

## Decision

- The app icon is the current robin drawing on a tile in the Marker navy `#1d3f8f` (`--pen` in
  `src/renderer/tokens.css`). The orange robin has the most contrast on navy, also at 16 px.
- The icon is a 1024 px PNG on the Apple icon grid: an 824 px rounded tile with a 100 px inset and
  the template shadow. macOS 26 then shows the tile as it is, with no gray tile around it.
- `scripts/make-app-icon.py` makes the icon from `src/renderer/assets/mascot/robin-idle.png`.
  The output is in git, so CI does not need Python or Pillow.
- The Mac build uses `build/icon.png` (1024 px). The Linux build uses the same icon at 512 px in
  `build/icons/512x512.png`. The `hicolor` icon theme has no 1024 px folder, and
  `packaging/aur/PKGBUILD` installs the 512 px file from the AppImage.
- An Icon Composer `.icon` file comes only if the plain PNG gets the gray tile again.
- The tray pictures come from the same script and drawing (#50). The macOS menu bar uses
  `resources/trayTemplate.png` (18 px) and `@2x` (36 px): the dark lines of the robin, black with
  alpha, so the menu bar tints them. The robin fills the full height. The lines grow before the
  shrink, so each line stays 1 to 1.5 px wide.
- `resources/tray.png` is the color robin at the full 64 px. The Linux tray and the onboarding
  drag icon use it.

## Consequences

- A change to the robin drawing or to `--pen` needs a new run of the script.
- The 512 px drawing grows about 2.4 times, so the icon is a little soft at full size. A larger
  drawing fixes this.
- The icon has no Liquid Glass layers. Nobody has tested it in the Dark, Tinted and Clear icon
  styles of macOS 26.
- The Linux app menu shows the same tile, with the clear 100 px inset around it.
- A change to the icon size of the Linux build also needs a change to `packaging/aur/PKGBUILD`.
- The privacy lists in System Settings (Accessibility, Screen Recording, Microphone) find the app
  by its bundle ID through LaunchServices. An old copy of the app with the same ID and version,
  for example in the Trash, can supply the old icon, and that icon gets the gray tile (#50). The
  build is not the cause. `docs/platform-notes.md` tells how to remove the old copies.
- At 18 px, the 1x menu bar picture shows only the main lines of the robin.

## Other options considered

- **The robin orange or the Marker paper white as the tile.** The orange robin is hard to see on
  orange, and a white tile looks like the gray tile at small sizes.
- **An Icon Composer `.icon` file now.** It needs Xcode and an electron-builder update, and the
  plain PNG already removes the gray tile.
- **An SVG source.** macOS has no built-in SVG to PNG converter, so the SVG also needs a tool.
