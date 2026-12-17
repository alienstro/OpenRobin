---
title: Run exact navigation commands through the existing approval gate
status: accepted
date: 2026-12-17
issue: none
---

## Context

ADR 0015 makes Robin wait for a spoken reply before it starts a job.
A tab change needs no screen analysis or plan.

## Decision

Robin recognizes six complete English commands from the user.
“Next tab” and “previous tab” use Ctrl+Tab and Ctrl+Shift+Tab.
“Scroll up” and “page up” use PageUp.
“Scroll down” and “page down” use PageDown.

Robin keeps cloud transcription and the existing approval rules.
The job sends one shortcut without a spoken acknowledgment, a model request, or a connection to tool servers.
Walkthroughs and voice approvals keep their existing paths.
The model and scheduled routines cannot select this shortcut path.
ADR 0021 adds media, app and search commands to this path, and a Smart mode that runs them with no prompt.

## Consequences

The active application determines what a shortcut does.
A successful job means that Robin sent the shortcut.
Robin does not verify the screen change.
Voice requests still start a local screen capture to avoid delays for other requests.

## Other options considered

A model can interpret more phrases, but it adds a network request.
Partial transcripts can miss a correction or a negative word.
