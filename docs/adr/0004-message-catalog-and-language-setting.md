---
title: Keep user-facing text in a typed message catalog and add a language setting
status: accepted
date: 2026-12-01
issue: none (phase 6, release)
---

## Context

Every text of the app was a string in the code or in the HTML. A translation needed a change in
about 40 files. The owner has not picked other languages yet. The voice answer must follow the
language, so the model, the speech-to-text model and the speech model all matter.

## Decision

- All user-facing text lives in `src/shared/locales/en.ts`, as flat dotted keys. `MessageKey` is the
  type of the keys, so the compiler rejects a wrong key in `t('…')`.
- One small layer (`src/shared/i18n.ts`) gives `t`, `tn` (plurals through `Intl.PluralRules`) and
  `setLocale`. It has no library. The main process and each window call `setLocale` once.
- A language is one file plus one line in `LOCALES`. A missing key uses English. A test checks the
  keys and the `{markers}` of every language against English.
- HTML pages use `data-i18n` attributes, filled by `applyI18n`. A text may hold only `<b>`, `<em>`,
  `<code>`, `<kbd>` and `<a>`, and the page gives each `<a>` its address, so a catalog cannot add a
  script or a link.
- The setting `language` is `auto` (the system language) or a locale code. The app saves the file
  first and then applies the new language. A change reloads the Settings, tour and jobs windows
  and builds the tray menu again. It does not reload the overlays: they hold the microphone and
  the live state, so they draw their texts again after a message. The panel reloads, and the app
  sends the card again, so an approval prompt keeps its buttons.
- The browser extension uses `_locales` and `chrome.i18n`. It follows the language of the browser,
  as the stores expect, not the setting of the app.
- The instructions that the app sends to the model stay in English. For a language other than
  English, the app adds "Answer in `<language>`", sends `language` to the speech-to-text model when
  the user chose the language by hand, and uses the voice of the language unless the user chose a
  voice.
- Ship English (the default) and Filipino (`fil`). `docs/translating.md` tells translators how to add a language. The speech-to-text code for Filipino is `tl`. The default speech model has no Filipino voice, so `voiceLimited` makes Settings show a note.

## Consequences

- A new text needs a key in `en.ts`. The test fails on a key that nothing uses.
- Some status lines (for example the hotkey status) keep the language that was active when the
  line was made, until the next event.
- The default speech models may not support a language. The translator guide says to check, and
  nobody has verified a language other than English.

## Other options considered

- A library such as `i18next`. Rejected: the app needs only keys, markers and plurals, and a
  library adds a dependency to the renderer bundles.
- JSON catalogs. Rejected: TypeScript gives checked keys at no cost.
- Translate the model instructions. Rejected: it makes the prompts hard to test and to review, and
  the model follows an "Answer in X" line well.
- Use the app language in the extension. Rejected: the extension has its own pairing flow, and
  browsers choose the language of an extension themselves.
