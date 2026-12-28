---
title: Ask for voice confirmation when the transcript omits Robin
status: accepted
date: 2026-12-28
issue: none
---

## Context

The local detector can hear “Robin” when the transcription service omits the name.
A service can also put a tone label before the name.
The microphone hears the chime, so a service can put a label such as “[beep]” after the name.
The user needs a way to recover a request without a shortcut.

## Decision

Remove initial bracket labels before the name check in ADR 0022.
Remove the same labels at the start of the request and at the start of a draft.
Keep a bracket label in the middle of a request, because the user can dictate it.
Keep the name check for automatic requests.
When the check fails, show a short request only if the user enables captions.
Keep one draft in memory for up to 20 seconds.
Require a new wake and the words “Robin, confirm” before the normal request path can use the draft.
Discard the draft on cancellation, timeout, or a different request.
Keep the usual action permissions.

## Consequences

A nearby person can see the draft and can confirm it.
The wake word does not identify a speaker.
A threshold of 0.12 recovered four missed synthetic requests and kept all eight earlier detections.
A similar name such as “Robinson” can still cause a chime and transcription.

## Other options considered

Automatic acceptance could send a screenshot after a false wake.
A second transcription of the same clip could cost more and still omit the name.
