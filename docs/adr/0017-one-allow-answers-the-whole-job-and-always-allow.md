---
title: One "Allow all for this job" answers the whole job, and an "Always allow" setting
status: accepted
date: 2026-12-10
issue: none
---

## Context

"Allow for this job" covered one kind of action (`click`, `move` or `scroll`). `key` and `type`
actions, tools and page actions asked each time (review B1, PR 6), because a grant would cover keys
or text that the user did not see. In a real job ("open the Calculator with Spotlight", 9 steps)
the user answered a prompt at almost each step, and called it churn. Common desktop agents ask once
for a task, or only before risky steps.

## Decision

- The card button is **Allow all for this job**. One click runs this action and every later action
  of the job with no prompt: clicks, keys, typing, tools and page actions. The grant ends with the
  job. The voice answers "allow all" and "allow for this job" give the same grant.
- The default stays: the first action of each job asks.
- Settings › Permissions › **Always allow** (off by default) runs each action of each job with no
  prompt. The gate reads the setting at each action, so a change applies to a running job at once.
  ADR 0021 makes it one mode of `agentPermissionMode`. A stored `agentAlwaysAllow: true` becomes
  that mode. ADR 0030 also puts it on the approval prompt, after a warning.
- These guards stay on in all cases: no typing into a password field, the caps for steps, tokens
  and cost, and Esc or **Stop** to stop.
- `ApprovalGate` keeps one flag for the job, in place of a set of granted kinds. The card no longer
  needs to know which actions can get a job grant.

## Consequences

- A job asks at most once, and with "Always allow" never.
- After the grant, the user does not see later keys, text, tool calls or page actions before they
  run. Text on the screen (a web page, an email) can tell the model what to do. This is the risk
  that review B1 named. The user accepted it, and the card still shows the first action.
- The tests of review B1 ("a job grant on key does not cover another key", "never gives a job grant
  for a tool", "does not give a job grant for a browser action") changed to the new rule.

## Other options considered

- A grant per kind, and per key combo for `key`. Built first in this PR. A 9-step job still asked at
  almost each step.
- Prompts only for risky steps (Enter, shortcuts, tools, page actions). Fewer prompts, but the model
  decides much with no check, and the risk list is hard to keep correct.
- No change (review B1). Safest, but a job asks at each step.
