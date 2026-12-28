# Compact Settings window: design

**Status:** the user approved the screens on 2026-12-28.
**Screens:** https://claude.ai/artifact/Ho9A5XX5VEYXkHMGUUmoLU (page "All screens", private to the user)

## Intent

Settings is one page of 12 sections. The user scrolls about 6 screens to see all of it.
The user could not find Permissions, because it was under "Agent jobs".
The new window shows one page at a time, and a user finds each setting by its page or by search.

## Goals

- Each page fits the window in its default state, in English.
- Permissions is a page of its own in the side menu.
- A search field finds a setting by its label, its page or a related word.
- The window opens at 720 × 624.

## Non-goals

- No change to the tour, the jobs window, the panel or the overlay.
- No new stored setting and no change to a stored setting.
- No new dependency.

## Approaches

|     | Approach                     | Trade-off                                               | Result               |
| --- | ---------------------------- | ------------------------------------------------------- | -------------------- |
| A   | 12 pages, same menu          | It is the smallest change. Many pages are almost empty. | Rejected             |
| B   | Fewer pages with a side menu | Some settings move. Related settings are together.      | **The user chose B** |
| C   | Tabs at the top              | It is the narrowest. Long Filipino names do not fit.    | Rejected             |

The user then asked for a clearer order. B changed from 7 pages to 8 pages in 3 groups.

## Pages

| Group             | Page (id)                   | Settings, in order                                                                               |
| ----------------- | --------------------------- | ------------------------------------------------------------------------------------------------ |
| Robin             | Key and models (`models`)   | API key, Sees and answers, Hears you                                                             |
| Robin             | Voice and keys (`voice`)    | Push-to-talk, Listen for "Robin", Tap twice, Ask-box keys, Voice, Voice style                    |
| Robin             | On screen (`screen`)        | Follow my cursor, captions, follow-up questions, rings and arrows, shortcut reminder             |
| Robin             | Memory (`memory`)           | Remember, Preferences, Past chats, Clear all memory                                              |
| What Robin may do | Permissions (`permissions`) | Ask me / Smart / Always allow, the Smart commands, Mac permissions, a button to Browser and apps |
| What Robin may do | Browser and apps (`apps`)   | Browser link, Paired browsers, Apps (MCP), Cua Driver                                            |
| What Robin may do | Routines (`routines`)       | Morning suggestions, My routines                                                                 |
| App               | General (`general`)         | Language, Updates, Welcome tour                                                                  |

## Behavior

- **Menu:** a click shows one page and hides the others. The highlighter marks the current page. The window opens on Key and models.
- **Save and Cancel:** they stay at the bottom of each page. Save stores the changes of all pages, as it does now.
- **Search:** text in "Find a setting" replaces the page with a list of matches. Each match shows its label and its page. A click opens the page, scrolls to the setting and gives it focus. An empty field shows the last page again.
- **Search text:** a match comes from the label, the page name, or the related words of that row. Case does not matter. Search uses the current language.
- **No match:** the page shows `No setting matches "printer".`
- **Permission mode:** three radio buttons replace the select. The Always allow warning keeps its full text.
- **Mac permissions:** Microphone, Screen Recording and Accessibility show "Allowed" or "Off". "Open" opens the page of macOS System Settings. "Allow…" asks macOS first when macOS can show its prompt.
- **Refresh:** the states refresh when the window gets focus, because the user changes them in another app.
- **Linux:** the Mac section and the Cua Driver do not show.
- **Add forms:** "Add an app" and "Add a routine" are closed until a click.
- **Robin note:** "I need the key first" shows only when no key exists.

## Constraints

- Each control keeps its element `id`, so the load and save code in `settings.ts` stays the same.
- All colours and type sizes come from `tokens.css` (ADR 0006).
- Pen blue is the only action colour. The highlighter marks only the current choice (ADR 0006).
- The permission texts keep their meaning (ADR 0017, ADR 0021).
- Each text is in the English and the Filipino catalog (ADR 0004).
- Only the Settings window can call the new IPC channels, through the existing `trusted` check.

## Left to the builder

- The exact row markup and class names.
- The Filipino words. The user checks them before the merge.
