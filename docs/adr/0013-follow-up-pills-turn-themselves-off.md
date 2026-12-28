---
title: The follow-up pills can turn themselves off through one narrow panel call
status: accepted
date: 2026-12-09
issue: '#51'
---

## Context

The follow-up pills stay on the screen for 60 seconds. The pills window does not take the
keyboard focus, so `Escape` cannot close it. The only way to turn the pills off was the
Settings checkbox "Show follow-up questions after an answer" (`showSuggestions`).

Only the Settings window can call `IPC.settingsSave`. The panel window can only ask, close, and
press the buttons of the walkthrough and agent cards.

## Decision

- The pills show a × and a "Don't show these" button in their own row under the pills.
- × uses the existing `IPC.panelClose`.
- "Don't show these" sends `IPC.panelHideSuggestions`. The channel has no payload. The main
  process accepts it only from the panel window, and only while follow-up pills show.
- The main process saves `{ ...getSettings(), showSuggestions: false }` with `saveSettings`. Then
  it sends `IPC.settingsChanged` to an open Settings window, which updates its checkbox.
- The morning ideas use the same pills window, but `morningEnabled` turns them off. So they show
  only ×, with `PanelInit.followUp` set to false.

## Consequences

- The panel can write one other setting: ADR 0030 lets the approval prompt turn on Always allow. Each
  new setting from the panel needs its own check in the main process.
- An open Settings window shows the new value, so its Save does not turn the pills on again.
- A failed save only goes to the log. The pills are closed, and they show again after the next
  answer.

## Other options considered

- Give the panel the full `settings.save` call. Rejected: a page that shows model output could
  then change every setting.
- Open Settings from the pills. Rejected: it does not remove the visit to Settings.
- Let "Don't show these" on the morning ideas set `showSuggestions`. Rejected: the morning ideas
  would still come back the next day.
