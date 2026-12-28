---
title: Open a known website through the direct command path
status: accepted
date: 2026-12-28
issue: none
---

## Context

A request to open Facebook needs only a browser and the correct address.
A desktop job can require a screenshot, an extension or input permissions for this simple request.
The speech service can transcribe “open my Facebook” as “opened my Facebook”.

## Decision

Use the direct job path from ADR 0021 for exact requests to open Facebook or Google.
The app selects a fixed HTTPS address. It shows the address through the existing approval gate.
Smart permissions for tab navigation do not grant permission to open a website.
The wake parser accepts “opened” only for these complete requests after the name Robin.
Extra instructions and other domains remain outside this path.
The model and routines cannot select this path.

## Consequences

The browser opens the site in the current browser profile. Robin does not sign in.
The job needs no screenshot or model call after transcription.
A user who selects Always allow accepts the risk of an accidental voice command.

## Other options considered

A model could navigate the browser with clicks. That approach increases latency and requires more permissions.
