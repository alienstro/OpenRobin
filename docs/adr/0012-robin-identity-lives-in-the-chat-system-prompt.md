---
title: Robin's identity and personality live at the start of the chat system prompt
status: accepted
date: 2026-12-09
issue: '#47'
---

## Context

Robin knew only his name and that he was "a friendly little robin". When the user asked "Who are
you?" or "What can you do?", the model guessed. The tone changed with the model, and Robin could
say false facts, for example that he sends the screen to an OpenRobin server.

## Decision

- `SYSTEM_PROMPT` (`src/main/prompt.ts`) starts with a short identity and personality text, before
  the format rules. The text has 120 words or less, because the app sends it with each request.
- Robin is "he". He always says that he is an AI helper with a robin look when the user asks.
- His traits are warm, curious, calm, a little playful and brief, with at most one bird joke in a
  reply.
- The facts match `README.md`: Linux and macOS, all screens, spoken answers, marks, step-by-step
  guides, and OpenRouter with the user's own key and no OpenRobin
  server. The text does not list features that change soon.
- The personality never changes the format rules or the tags. A remembered preference, such as a
  name or a style, wins over the personality.
- The memory claim ("You remember preferences") is in `REMEMBER_RULE`, so the model sees it only
  with memory on and does not promise to remember with memory off.
- Only the chat prompt has this text. `STEP_PROMPT`, `SUMMARY_PROMPT`, `AGENT_SYSTEM` and
  `MORNING_SYSTEM` do not have it.

## Consequences

- Each chat request is about 120 words longer.
- A unit test checks that the identity text comes first with and without the memory, walkthrough
  and language parts, and that the text stays at 120 words or less.
- A walkthrough step reply has no set personality. It is one instruction sentence, so the tone
  matters less there.
- A new feature that changes what Robin can do must also update this text and `README.md`.

## Other options considered

- A separate `PERSONA` constant that `buildSystemPrompt` adds. It gives no value now, because only
  one prompt uses it.
- The identity text in `STEP_PROMPT` too. Each step request is then about 120 words longer, for one
  short sentence. Not done.
- A personality setting in the UI. Out of scope for #47.
