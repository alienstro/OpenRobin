---
title: Voice answers ask for low reasoning effort and keep token room for the answer
status: accepted
date: 2026-12-10
issue: 'none (found in the doodle check, ADR 0014)'
---

## Context

"Draw me a Minecraft character" gave "OpenRouter had a problem (the AI model)". The stream sent
no text at all. `chatStream` asked for `max_tokens: 700` and sent no reasoning setting.

On OpenRouter, reasoning tokens count against `max_tokens` together with the answer. Claude
Sonnet 5.5 uses adaptive thinking: it decides how much to think, it cannot turn thinking off
(HTTP 400), and it ignores `reasoning.max_tokens`. A hard drawing made it think through the whole
700 tokens, so no answer was left. Doodles (ADR 0014) make such requests more frequent.

## Decision

- `chatStream` sends `reasoning: { effort: 'low' }`. A voice answer must start fast, and the
  answer is 1 to 4 short sentences.
- The default `max_tokens` of `chatStream` is 2000, so reasoning and a sketch both fit. Only the
  tokens that the model uses are billed.
- `chat()` (the agent and the morning routine) stays as it is. Those callers set their own caps
  for cost.

## Consequences

- A model with no reasoning ignores the setting. A model that rejects `effort: 'low'` would fail
  every answer. Change this setting first if a new chat model gives HTTP 400.
- A very hard question can still use all 2000 tokens. The user then sees the same error text.
- The agent can still hit the same empty answer with its 900-token cap.

## Other options considered

- **Only a higher `max_tokens`.** It fixes the empty answer but lets the model think longer, and
  the voice starts later.
- **`reasoning.max_tokens` or `enabled: false`.** Sonnet 5.5 ignores the first and rejects the
  second.
- **The same setting in `chat()`.** The agent picks screen actions, where more thinking helps.
  It needs its own decision.
