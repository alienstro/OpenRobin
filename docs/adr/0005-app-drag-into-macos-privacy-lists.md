---
title: Let the user drag the app file into the macOS Screen Recording and Accessibility lists
status: accepted
date: 2026-12-09
issue: '#23'
---

## Context

The tour opens the Screen Recording pane and the Accessibility pane of System Settings. Each list
is long, and OpenRobin can be absent from it. The pane URL opens the list only. It cannot select an
app.

## Decision

- Step 3 of the tour shows a drag icon when the app is a packaged Mac app and Screen Recording is
  not `granted`.
- Step 4 of the tour shows the same drag icon when the app is a packaged Mac app and Accessibility
  is off.
- Each drag icon reports a failed drag in the status line of its own step.
- The page sends no path. The main process drags only the `.app` folder that holds its executable.
  Both icons use the same IPC call, because both lists take the same file.
- The drag starts through `webContents.startDrag`. The drag icon is `resources/tray.png`, because
  the package does not hold `build/`.
- The settings buttons stay. An unpackaged run and Linux get no drag icon.
- The tour window sets `acceptFirstMouse`. System Settings is in front when the user starts the
  drag. Without the option, macOS uses the first mouse press only to activate the tour window.
- As a result, the first click on an inactive tour window on macOS also operates the control.

## Consequences

- The app learns only that the drag started. It cannot learn where the user drops the file.
- A drop on the desktop or in a folder makes a copy of `OpenRobin.app` there. Electron allows only
  a copy for a drop outside the app.
- The user must still turn the switch on. For Screen Recording, OpenRobin must also start again.
  The tour asks for that restart only at the end (ADR 0012).

## Other options considered

- A file picker. Rejected: the user must still find OpenRobin.
- A drag for the Microphone step. Rejected: the Microphone list has no add control. Only the
  system prompt adds an app to it.
- A drag for Input Monitoring. Rejected: the tour has no Input Monitoring control, and the app reads
  no Input Monitoring status, so the icon has no rule to hide it.
