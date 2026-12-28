---
title: Keep the design values of all windows in one shared file, and ship the fonts with the app
status: accepted
date: 2026-12-09
issue: '#28 (part of #27)'
---

## Context

Each window (settings, tour, jobs, panel, overlay) declared its own colours and fonts in its own
`:root` block. A change to the look had to be made five times, and the windows drifted apart. The
app shipped no font file, so each desktop showed a different system font. The new "Marker" design
gives all windows one look. Each window has a Content-Security-Policy, and the app must work
with no network.

## Decision

- `src/renderer/tokens.css` holds all the design values: the colours, the fonts, the radius, the
  focus ring and the type scale. Each window HTML links it before its own CSS file.
- A window CSS file uses these values and declares none of them again. A value that only one
  window needs and that is not part of the Marker design, such as a window size, stays in that
  window file. A colour or a type size of the Marker design goes in `tokens.css`, also when only
  one window uses it first. The settings window (#29) added `--pen-tint`, `--shadow-list`,
  `--highlighter-mark` and four type sizes in this way. The compact Settings window (ADR 0028) added `--switch-off`. The jobs window and the panel (#31)
  added `--warn` and `--shadow`. The ask box of the panel added `--radius-field`, `--radius-card` and `--focus-glow`. Each token has one name for one value: the tour note is
  `--text-note-large` (21 px), and the settings note is `--text-note` (19 px).
- The welcome tour links only `tokens.css` and `onboarding.css`. It does not take its base look
  from `settings.css`, so a change to the settings window cannot move the tour (#30).
- Pen blue (`--pen`) is the only action colour. The highlighter (`--highlighter`) marks only the
  current choice.
- Atkinson Hyperlegible (400, 700) is the font of all text. Kalam (400, 700) is only for the short
  handwritten notes of the robin.
- The fonts ship as local `woff2` files in `src/renderer/assets/fonts/`, with their OFL licence
  files. They are the Latin and Latin Extended subsets from Google Fonts, with the
  `unicode-range` of each subset. No window loads a font from the network, and no npm package
  holds the fonts.
- The type scale keeps the sizes that the windows used before (12, 14, 16 and 22 px). The overlay
  answer adds `--text-answer` (17 px), because it floats over any app (#32). The settings window
  (#29) adds the sizes 13, 15, 19 and 21 px. The welcome tour (#30) adds 13, 15, 17, 21, 26
  and 28 px in its own block at the end of `tokens.css`.
- `test/design-tokens.test.ts` checks the links, the values, the font files, the licences and the
  CSP of each window.

## Consequences

- A change to a colour or a font is one change in `tokens.css`.
- The CSP stays `default-src 'self'`. Vite emits each font file next to the CSS, because each file
  is larger than its inline limit of 4 KB. A font file under 4 KB becomes a `data:` URL, and the
  CSP then blocks it.
- The settings window (#29), the welcome tour (#30), the overlay (#32), the jobs window and the
  panel (#31) use these values. `--desk` has no user yet. Sub-issue #33 updates the screenshots
  in `docs/shots/`.
- The fonts add about 80 KB to the app.
- A character outside the two subsets uses the system font.

## Other options considered

- A `:root` block in each window CSS file. Rejected: the windows drift apart again, which is the
  problem of #27.
- Load the fonts from Google Fonts. Rejected: the CSP blocks remote content, and the app must
  work offline.
- An npm package such as `@fontsource/atkinson-hyperlegible`. Rejected: it adds a dependency for
  four small files.
