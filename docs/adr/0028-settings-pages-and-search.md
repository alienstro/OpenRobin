---
title: Show Settings one page at a time, with a search that reads the page
status: accepted
date: 2026-12-28
issue: none
---

## Context

Settings was one page of 12 sections. The user scrolled about 6 screens to see all of it.
The user could not find Permissions, because it was under "Agent jobs".

## Decision

- Settings shows one page at a time. A side menu lists 8 pages in 3 groups:
  - Robin: Key and models, Voice and keys, On screen, Memory.
  - What Robin may do: Permissions, Browser and apps, Routines.
  - App: General.
- Permissions is a page of its own, so that the user can find it in the menu.
- The window opens with a content size of 720 × 624. In English, each page fits in its default state.
- "Find a setting" builds its list from the page at each search. The list thus follows the current
  language and the rows that the system hides. A row can have related words in the catalogs
  (ADR 0004), so that a person finds it with a word that its label does not have.
- Save stores the settings of all pages at once, as before. A change of page does not drop an edit.
  These store on their own: a key that passes "Test key", the Preferences text, the deletion of
  notes, the browser link, the apps with their trust switch, and the routines.
- For Accessibility, "Allow…" opens System Settings together with the macOS prompt. macOS does not
  tell the app if it showed the prompt, so the prompt alone can leave the button with no effect.

## Consequences

- A user moves between pages or searches, and does not scroll through all settings.
- Each new setting needs a page. A row needs the `data-setting` mark, or search does not find it.
- The user can see a macOS prompt and System Settings at the same time.

## Other options considered

- 12 pages with the same menu. It is the smallest change, but many pages are almost empty.
- Tabs at the top. It is the narrowest, but long Filipino names do not fit.
