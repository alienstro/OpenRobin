---
title: The approval prompt can turn on Always allow after a warning
status: accepted
date: 2026-12-29
issue: none
---

## Context

The user could not find **Always allow** (ADR 0017). The prompt that asked the question did not name
it. In Settings, the user selected it but did not click Save. Nothing said that the mode was not on,
so the next job asked again.

## Decision

- The approval prompt has a fourth choice, **Always allow, for every job…**. It is a link under the
  three buttons, so that nobody takes it for the normal answer.
- The link opens a warning in the same card. Only **Turn on Always allow** saves the mode. **Back**
  returns to the question. No answer in 90 seconds still counts as **Deny**.
- The main process accepts the choice only from the panel window, and only while the approval prompt
  shows. The message can save only `agentPermissionMode: 'always'` (ADR 0013).
- The action runs only after the save. If the save fails, the prompt stays open.
- The voice and the jobs window cannot turn it on. The voice can hear other people, and the jobs
  window does not show the warning.
- In Settings, "Not on yet. Click Save." shows when the mode or a Smart category differs from the
  saved value. Search also finds the mode with words such as "skip" and "approve".

## Consequences

- Two clicks at the first question turn on the mode for all later jobs.
- The user turns it off in Settings › Permissions, as before. The warning tells this.
- The default stays **Ask me**. The guards of ADR 0017 stay on in all modes.

## Other options considered

- One click with no warning. Rejected: the mode covers all later jobs, and a wrong click is easy.
- Save the mode in Settings at the click. Rejected: all other choices on that page wait for Save.
- Make **Always allow** the default. Rejected: text on a web page can then start actions that a new
  user did not accept.
