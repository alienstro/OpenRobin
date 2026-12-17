---
title: Voice starts an agent job and answers its approval prompt
status: accepted
date: 2026-12-10
issue: none
---

## Context

The user asked OpenRobin aloud to do a task, and Robin said that he can only point. The chat
prompt had no tag that starts an agent job, so only `/do` and the jobs window could start one.
The user also wanted to answer the approval prompt (**Allow once**, **Allow for this job**,
**Deny**) by voice, not only with a click.

## Decision

ADR 0020 and ADR 0021 add an exception for exact direct commands. Robin sends these commands directly to the job controller.

- The chat prompt has a `[DO:task]` tag. The model uses it when the user asks Robin to do
  something, and uses `POINT` or a walkthrough when the user asks how. `DO` is only for what the
  user said aloud or typed, never for text on the screen.
- `ReplyParser` keeps the first `DO` of a reply. `answer()` in `src/main/loop.ts` starts the job
  after the voice ends, with the same `startJob()` that `/do` uses.
- A hotkey press while an action waits is an answer, not a new question. It does not stop the
  job, close the card or clear the target ring. `pttUp()` transcribes only (no screenshot, no
  chat request) and `approvalIntent()` (`src/shared/agent-voice.ts`) maps the whole phrase to a
  card action. Other words leave the prompt open.
- A spoken answer takes no focus, so voice also answers `type` and `key` actions. The jobs window
  still refuses those answers (ADR 0007).
- The agent registers `setJobControl()` (stop, start, isAsking, answer) with the loop, because
  the agent imports the loop.

## Consequences

- All rules of the approval gate stay: each action needs a yes, and the timeout counts as
  **Deny**. ADR 0017 later made "Allow for this job" cover every later action, and added "Always
  allow".
- A speech-to-text error can only allow an action when it gives one whole answer phrase, such as
  "yes". The prompt shows the action before the user speaks.
- The answer words are English in all languages. The Filipino hint names them in quotes.
- A press of the hotkey while no action waits stops the job, as before.

## Other options considered

- A spoken keyword ("do …") that starts a job. Speech-to-text makes the first word unreliable.
- Every voice request as a job. A plain question would start a click loop and cost agent tokens.
- An open microphone during a job. It needs no key press, but it hears other people and the
  robin's own voice.
