---
title: The jobs window also answers the permission request of the agent
status: accepted
date: 2026-12-09
issue: '#31 (part of #27)'
---

## Context

Before this change, only the panel next to the pointer showed the permission request of an agent
job. The Marker design shows the request in the jobs window too, under the step that waits, with
the same three buttons: Allow once, Allow for this job and Deny. The jobs window got only the job
record, which has no waiting action, and it had no way to send an answer.

## Decision

- The jobs snapshot carries the waiting action (`approve`) and the take-back hint (`hint`).
- The jobs window sends its answer on `jobs:answer`. The main process accepts only `once`, `job`
  and `deny`, and only from the jobs window.
- The answer goes to `onAgentCard`, the same function as a click in the panel. The approval gate,
  the 90-second timeout and the rule that `type` and `key` get no job grant do not change. The
  first answer from either window counts.
- A `type` or `key` action takes its answer only in the panel. The jobs window shows the question
  and says to answer next to the pointer, and the main process ignores such an answer from the
  jobs window. A click in the jobs window makes OpenRobin the active app, and on macOS the hide
  does not give the focus back, so the typed keys could miss the target app.
- After an answer, the jobs window hides when it holds the focus, as at the start of a job, so
  that it cannot catch the typing of the agent.

## Consequences

- The user can answer from the window where they read the steps.
- The agent cannot answer its own request: the job waits for the answer before its next action.
- A user who answers in the jobs window does not see the next steps until they open it again.
- A click answered in the jobs window can leave OpenRobin as the active app. A click action does
  not need the focus, so this is safe for click, move and scroll.

## Other options considered

- Show the request in the jobs window as text only, and answer in the panel. Rejected: the design
  asks for the buttons, and two places with one place to answer confuse the user.
- Keep the request only in the panel. Rejected: the first "Done when" item of #31 needs the card
  in the jobs window.
