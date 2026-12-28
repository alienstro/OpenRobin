# Compact Settings Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans to do this plan task by task. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Show Settings as 8 short pages with a search field and a Permissions page.

**Architecture:** `settings.html` keeps one `<section>` for each page, and the menu hides all but one. Two pure functions in `settings-menu.ts` pick the page and find the settings. The Mac states come from the existing `permissions()` in `mac-permissions.ts`.

**Tech stack:** Electron, TypeScript, plain HTML and CSS, Vitest. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-28-compact-settings-design.md`

## Workspace

Branch `feat/compact-settings`, in the folder `OpenRobin-compact-settings`. It starts from the hands-free commit `7acf6c1`.

## Global constraints

- Keep every control `id` of `settings.html`. The load and save code depends on them.
- Use only values of `tokens.css` (ADR 0006). A new value goes in `tokens.css`.
- Put each new key in `en.ts` and `fil.ts` in the same task. `i18n.test.ts` fails if one is missing or unused.
- Page ids: `models`, `voice`, `screen`, `memory`, `permissions`, `apps`, `routines`, `general`.
- Run only the tests of the task: `npx vitest run <files>`. Task 7 runs the full gate.
- Commit messages have no attribution line.

## Review focus

1. A user records new keys, then opens another page. The recorder must cancel, and the keys must work again. (Task 2)
2. Search text has spaces only. The last page must stay. (Task 1)
3. A setting is hidden, such as Ask-box keys or the Mac section on Linux. Search must not list it. (Task 5)
4. macOS has Screen Recording as "denied". "Allow…" must open System Settings, because macOS shows no second prompt. (Task 4)
5. A user changes a setting on one page and saves on another page. Both changes must save. (Task 2)

---

### Task 1: The page and search functions

**Files:** `src/renderer/settings-menu.ts`, `test/settings-window.test.ts`

**Produces:**

- `showPage(pages: { id: string; hidden: boolean }[], id: string): number` hides all but one page and returns its index. An unknown id shows page 0.
- `interface SettingRow { label: string; page: string; words: string }`
- `findSettings<T extends SettingRow>(rows: T[], query: string): T[]` keeps the order of the rows.

- [ ] Write the tests: `shows one page and hides the others`, `shows the first page for an unknown id`, `finds a setting by label, page name and related word`, `ignores case and outer spaces`, `finds nothing for spaces only`.
- [ ] Run them. They fail because the functions do not exist.
- [ ] Add the two functions. Keep `currentSection` and `SPY_LINE` until Task 2.
- [ ] Check: `npx vitest run test/settings-window.test.ts`. Commit.

### Task 2: Eight pages and the new menu

**Files:** `settings.html`, `settings.ts`, `settings-menu.ts` (all in `src/renderer/`), both catalogs, `test/settings-window.test.ts`, `test/shortcut-hint.test.ts`

This task has more than 4 files. The i18n tests bind the page and the catalogs, so a split fails the gate.

**Consumes:** `showPage`, `markCurrent`.
**Produces:** `openPage(id: string): void` in `settings.ts`. Each page is `<section id="page-<id>">` with one `<h2 id="h-<id>">`. Each menu link is `<a href="#h-<id>">`.

- [ ] Change the menu tests to the 3 groups and the 8 links of the spec, in order.
- [ ] Add `each control has the same id as before`: list all the current control ids in the test, and find each one time in the page.
- [ ] Add `puts each setting on its page`: `permission-mode` in `permissions`, `combo-tts` in `voice`, `cua-driver` in `apps`, `shortcut-hint` in `screen`.
- [ ] Move the sections in `settings.html`. Remove the old group and section keys that no page uses.
- [ ] Replace the scroll code at the end of `settings.ts` with `openPage`. Cancel an active key recorder in it.
- [ ] Remove `currentSection`, `SPY_LINE` and their tests.
- [ ] Check: `npx vitest run test/settings-window.test.ts test/shortcut-hint.test.ts test/i18n.test.ts`. Run `npm run typecheck`. Commit.

### Task 3: The compact look

**Files:** `src/renderer/settings.css`, `src/renderer/settings.html`, `src/main/settings-window.ts`, `test/settings-window.test.ts`

- [ ] Change the size test: content size 720 × 624, `minWidth` 720, `minHeight` 480, `useContentSize: true`.
- [ ] Add `draws each check box as a switch, with a focus ring`. Add `role="switch"` to the setting check boxes.
- [ ] Set the menu to 184px. Set fields and buttons to 34px. Put the label left and the control right, with a `--rule` line between the rows.
- [ ] Remove the large space under the last section. Only the scroll menu needed it.
- [ ] Put "Add an app" and "Add a routine" in `<details>`. Show the robin note only when `snap.key.source` is not `stored` or `env`.
- [ ] Let a row wrap when its text is long, so that Filipino fits.
- [ ] Check: `npx vitest run test/settings-window.test.ts test/design-tokens.test.ts`. Commit.

### Task 4: The Permissions page

Do this task in two commits. Review it with care, because it touches permissions.

**Commit 1 files:** `src/shared/ipc.ts`, `src/preload/index.ts`, `src/main/mac-permissions.ts`, `src/main/settings-window.ts`, new `test/mac-permissions.test.ts`

**Produces:**

- `requestMacPermission(pane: MacPane): Promise<void>` in `mac-permissions.ts`
- `api.macPermissions(): Promise<MacPermissions>` and `api.requestMacPermission(pane: MacPane): Promise<void>` for Settings

- [ ] Write the tests: `asks macOS for a microphone that is not determined`, `opens the pane for a denied microphone`, `shows the Accessibility prompt when it is off`, `opens the pane for a permission that is on`, `opens the pane for Screen Recording`.
- [ ] Add the function and the two channels. Use the existing `trusted` check. Refuse an unknown pane, as `onboarding.ts` does.
- [ ] Check: `npx vitest run test/mac-permissions.test.ts`. Run `npm run typecheck`. Commit.

**Commit 2 files:** `src/renderer/settings.html`, `src/renderer/settings.ts`, both catalogs, `test/settings-window.test.ts`

- [ ] Write the tests: `has Ask, Smart and Always allow as radio buttons`, `keeps the Always allow warning`, `hides the Mac section off macOS`.
- [ ] Replace the `permission-mode` select with a radio group of the same name. The saved values stay `ask`, `smart` and `always`. The `<fieldset>` takes the id `permission-mode`.
- [ ] Add the three Mac rows. Load them in `init()` and on window `focus`. Add the button that calls `openPage('apps')`.
- [ ] Check: `npx vitest run test/settings-window.test.ts test/i18n.test.ts`. Run `npm run typecheck`. Commit.

### Task 5: Search

**Files:** `src/renderer/settings.html`, `src/renderer/settings.ts`, both catalogs, `test/settings-window.test.ts`

**Consumes:** `findSettings`, `openPage`.

- [ ] Mark each setting row with `data-setting`. Put related words in `data-find="<catalog key>"` on the rows that need them.
- [ ] Write the tests: `each page has a searchable setting`, `each data-find key is in the catalog`, `"permission" finds the mode, the 3 Mac rows, the browser link and the apps`.
- [ ] Add the field with the label "Find a setting" and the result list. Build the rows from the page, so that the current language works.
- [ ] Skip a row that is hidden, or that is in a hidden box of its page.
- [ ] Make each result a `<button>`. A click calls `openPage`, scrolls to the row and focuses its control. Escape clears the field.
- [ ] Announce the number of matches in a `role="status"` element.
- [ ] Check: `npx vitest run test/settings-window.test.ts test/i18n.test.ts`. Run `npm run typecheck`. Commit.

### Task 6: Docs and the decision record

**Files:** `docs/adr/0028-settings-pages-and-search.md`, `README.md`, the docs that name a Settings page

- [ ] Write ADR 0028: one page at a time, Permissions on its own page, search built from the page. Check first that no open pull request uses 0028.
- [ ] Correct the window values in ADR 0006, and the page names in ADR 0017 and ADR 0021. Do not change their decisions.
- [ ] Find each old path: `grep -rnE "Settings (›|→|>)" README.md docs/*.md`. Correct it to the new page.
- [ ] Check: the same `grep` shows only the 8 page names. Commit.

### Task 7: See it in the app and run the gate

**Files:** `src/main/selfshot.ts`, `docs/shots/smart-permissions.png`, `docs/shots/settings-memory.png`

- [ ] Change `selfshot.ts` to click each menu link in place of `scrollIntoView`. Take all 8 pages in English and in Filipino.
- [ ] Run the self-shot. Look at each picture: no cut text, no page scroll in English, and the Voice list is fully visible.
- [ ] By hand on macOS: do the 5 cases of "Review focus". Turn off Accessibility, return to Settings, and see "Off".
- [ ] Replace the two pictures that the docs show.
- [ ] Run the full gate one time: `npm run check && npm run build`. Commit.
- [ ] Run one `/code-review` over the branch. Allow one fix round.
