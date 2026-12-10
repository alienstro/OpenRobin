---
title: A mouse move stops a job only while an action runs
status: accepted
date: 2026-12-10
issue: none
---

## Context

The mouse watch (`PointerWatch`) was on for the whole job: while the model thought, while the card
waited for an answer, and while an action ran. It started again 0.5 s after each answer. Any small
move of the user stopped the job, for example a move to take a screenshot. The user found it too
sensitive and wanted to use the computer while Robin works.

The watch exists so that the hand of the user and the input of the agent never fight: a move of the
user during a click can send the click to the wrong place. That can only happen while the agent's
input runs.

## Decision

- The job calls `acting(true)` just before the input of an action (the move and the click, or the
  typing) and `acting(false)` just after it, also after an error.
- `acting(true)` arms the watch from the last pointer position with no quiet wait
  (`arm(at, now, false)`), so it judges the first sample. `acting(false)` pauses it.
- The watch does not run while the model thinks, while the card waits, or for tool and page actions.
- Esc, the **Stop** button, the tray and the hotkey (when no action waits) stop a job at any time.
- The hint now says "Press Esc or Stop to stop. You can use the mouse between steps."

## Consequences

- The user can move the mouse and click in other apps between the steps of a job.
- A step can act on a screen that the user changed after the screenshot. The approval card shows
  the action first, and a granted or "Always allow" action does not (ADR 0017).
- A move of the user during the short input still stops the job.

## Other options considered

- A larger or longer move to stop. Smaller change, but a normal move can still stop a job.
- No mouse watch, only Esc and **Stop**. A move during a click could send the click to the wrong
  place.
- A pause in place of a stop. The user still cannot work while Robin works.
