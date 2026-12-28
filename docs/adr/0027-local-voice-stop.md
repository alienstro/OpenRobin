---
title: Detect Robin stop locally during answers and jobs
status: accepted
date: 2026-12-28
issue: none
---

## Context

A user needs to stop Robin during an answer, a desktop action, or a request for approval.
The normal wake path records a command and sends it for transcription.
Robin must avoid a new request while an answer or a job runs.

## Decision

When the user enables the wake word, keep the microphone active during answers and jobs.
During that time, use a local detector for “Robin, stop” instead of the normal wake detector.
Discard the audio after local detection. Use the same stop action as the tray.
Reset each detector when Robin changes modes. Manual microphone input keeps its own path.

## Consequences

The user can interrupt Robin without a button or a network request.
A nearby voice can stop Robin. A stop cannot undo an action that Robin completed.
The local model uses additional memory during the session.

## Other options considered

A single word such as “stop” can occur in normal speech.
Remote transcription adds delay and sends audio during an answer.
