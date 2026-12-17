---
title: Smart permissions run allowed direct commands with no prompt
status: accepted
date: 2026-12-17
issue: '#65'
---

## Context

Each job asks before its first action (ADR 0017). A user who says "next tab" must answer a prompt
for one shortcut, or turn on **Always allow** for all jobs. The user wants routine commands to run
at once and wants control of sensitive actions. ADR 0020 already runs six exact navigation commands
as one job action with no model request, but each one still asks.

## Decision

- Settings › Agent jobs › **Permissions** has three modes: **Ask** (default), **Smart permissions**
  and **Always allow**. The setting is `agentPermissionMode`.
- Smart permissions has one switch for each category (`agentSmart`): navigation, app launches,
  media controls and web searches. All four are on by default. The mode itself is off by default.
- The direct commands are a fixed English list in `src/shared/agent-direct.ts`. Only the whole text
  of the user counts. A question, a second request (`and`, `then`, a comma) or another word goes to
  the model.
  - Navigation: the six commands of ADR 0020.
  - Media: "play", "pause", "next track", "volume up", "mute" and similar words. Each one presses
    one media key. Play, pause, mute and unmute press a toggle key, because macOS has no separate
    keys.
  - Apps: "open" plus calculator, terminal, files, text editor or system settings. macOS runs
    `/usr/bin/open -b <bundle id>`. Linux runs the first known program on the `PATH`, and
    `xdg-open` with the home folder for files.
  - Search: "search for …", "search the web for …" or "google …". The browser opens
    `https://duckduckgo.com/?q=<encoded query>`.
- No shell runs a command, and no text of the user goes into a command. The query goes only into
  the encoded web address.
- The voice, the ask box, `/do` and the jobs window send a direct command to the job. A routine, the
  model (`[DO:…]`), a suggestion pill, the screen and a walkthrough never do.
- The gate checks the source and the actual action. In Smart mode an action runs with no prompt
  only when the source is a direct command, the action is one of the fixed actions, and its
  category is on. The same shortcut from the model asks.
- In Smart mode a job grant does not cover an action that may send a message, delete data or make a
  purchase (`isRisky` in `src/shared/agent-action.ts`). That action asks each time.
- Ask and Always allow keep the rules of ADR 0017. A stored mode that the app does not know counts
  as Ask. A stored `agentAlwaysAllow: true` with no mode becomes Always allow.
- An app or a search opens no input session. The Esc and mouse watch of each job still starts, so
  a first job can still show the dialog of that watch.
- A failed command ends the job with the reason. The job never runs it again.

## Consequences

- Speech still goes to the cloud transcription model. Only the step after the transcript is local.
- `isRisky` is a best effort, like `sensitiveReason`. A word list can miss a control, or ask for a
  harmless control. Smart mode adds prompts and never removes the job grant rules of Ask.
- The commands are English only. Other languages go to the model, as before.
- The active app decides what a shortcut or a media key does. A successful job means that the app
  sent the key or started the command. It does not check the screen.
- An old app version that reads the new settings file does not find `agentAlwaysAllow`, so it asks.

## Other options considered

- Let the model choose the category of a model action. Text on the screen can trick the model, so
  the model cannot give itself a permission.
- Use an "Always allow" switch for each category. Then a model job could use a category with no
  check of the source.
- Use the default search engine of the browser. No common platform API gives it to an app, so the
  app uses one fixed engine.
