---
title: The tour asks for the macOS restart only at the end
status: accepted
date: 2026-12-09
issue: '#44'
---

## Context

On macOS, a new Screen Recording permission works only after the app starts again. Step 3 of 6
of the tour told the user to start OpenRobin again. Users quit at that point and did not come
back, so they did not see the Shortcut, Morning and Demo steps.

The macOS prompt also has a "Quit & Reopen" button. A quit in the tour lost the tour position.

## Decision

- The tour asks for the restart one time, at the end. On the Demo step, the last button is
  "Restart OpenRobin". It saves the tour as done, then calls `app.relaunch()` and `app.quit()`.
- The rule for the restart is: macOS, and Screen Recording was not `granted` when the process
  started (`restartNeeded` in `src/shared/onboarding.ts`). The app reads the status at the start,
  because a new permission works only after the next start.
- Step 3 does not tell the user to start OpenRobin again. Its texts say that OpenRobin restarts at
  the end of the tour.
- Before the restart, the tour opens no Screen Recording dialog. The step 3 test calls
  `captureForModel` with `prompt: false` and says that the shot works after the restart. The Demo
  step takes no screenshot and says "restart to finish the setup".
- A skip after step 3 (the Skip button, Escape or a window close) shows one notice, with
  "Restart now" and "Later". A skip before step 3 shows no notice.
- When a restart is needed, each step change saves the step in `onboardingResume`. A quit is no
  skip. If the app quits in the tour, the next start opens the tour at the saved step. If the saved
  step is Screen and Screen Recording is now `granted`, the tour opens at step 4.
- The end of the tour sets `onboardingResume` to 0. The tour that the tray opens again starts at
  step 1.

## Consequences

- A new Mac user sees all 6 steps before the restart.
- The app cannot learn if the user turned on the switch before the restart. So the tour asks for
  the restart also when the user did not turn it on. After that restart, the first question shows
  the normal Screen Recording dialog.
- Before the restart, the demo does not run. macOS can report `granted` before the restart, but
  the shot fails until then. So the user hears the first answer only after the restart.
- The normal question flow keeps its own Screen Recording dialog and error text.
- Linux has no restart. Its tour does not change.

## Other options considered

- Keep the restart at step 3 and save the step only. Rejected: the restart in the middle of the
  tour is the cause of the lost users.
- Show the restart as a 7th step. Rejected: the progress bar, the step texts and the step numbers
  of the tour all count 6 steps.
- Restart with no question at the end. Rejected: the user must see why the app closes.
