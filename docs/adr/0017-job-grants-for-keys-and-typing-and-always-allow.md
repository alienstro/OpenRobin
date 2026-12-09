---
title: Job grants for keys and typing, and an "Always allow" setting
status: accepted
date: 2026-12-10
issue: none
---

## Context

The approval card of a `key` or `type` action had only **Allow once** and **Deny**. Review B1
(PR 6) removed the job grant for these kinds, because a grant would cover keys or text that the
user did not see, such as Enter after a typed command. In a real job ("open the Calculator with
Spotlight") the user then answers a prompt for each key and each text. The user asked for
**Allow for this job** on these cards, and for a setting that allows every action.

## Decision

- **Allow for this job** shows for `key` and `type` actions too.
  - A `key` grant covers the same key combo only. A grant on `cmd+Space` does not cover Enter or
    `cmd+Q`, which still ask.
  - A `type` grant covers all later text of the job, because each text is different.
- Settings › Agent jobs › **Always allow** (`agentAlwaysAllow`, off by default) runs each action
  with no prompt, tools and page actions included. The gate reads the setting at each action, so
  a change applies to a running job at once.
- These guards stay on in all cases: no typing into a password field, the caps for steps, tokens
  and cost, and Esc or a move of the mouse to stop.
- Tools and page actions still get no job grant. They ask each time, unless "Always allow" is on.

## Consequences

- Fewer prompts in a job, and with "Always allow" none.
- With a `type` grant, the user does not see later text before it is typed. Text on the screen
  (a web page, an email) can tell the model what to type. This is the risk that review B1 named.
  The user accepted it for this grant.
- With "Always allow", nothing checks an action before it runs. The setting shows a warning line.
- The tests "a job grant on type does not cover other text" and "the prompt offers the job grant
  for pointer kinds only" changed to the new rule.

## Other options considered

- A `key` grant for all keys. Fewer prompts, but Enter or `cmd+Q` would also run with no prompt.
- "Always allow" for pointer actions only. Safer, but most jobs still ask for each key and text.
- No change (review B1). Safest, but a job asks for each key and text.
