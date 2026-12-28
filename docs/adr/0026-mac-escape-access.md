---
title: Use existing Mac access for the Escape key
status: accepted
date: 2026-12-28
issue: none
---

## Context

A direct website request opens a URL without keyboard input.
The global Escape listener can cause a Mac control prompt before Robin opens the website.

## Decision

Check Mac access without a prompt before Robin starts the global key listener.
If Robin lacks access, keep the mouse watch and the Stop button.
The native input backend still requests access for jobs that need desktop control.
Keep the approval modes from ADR 0021.

## Consequences

Escape works on a Mac when Robin has access at the start of the job.
Users can stop a job without keyboard access.
Always allow skips action approvals in Robin. It cannot grant Mac permissions.

## Other options considered

A prompt at startup would request control from users who only ask questions.
