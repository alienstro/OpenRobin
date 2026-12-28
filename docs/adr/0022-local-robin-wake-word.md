---
title: Detect Robin locally before a voice request
status: accepted
date: 2026-12-28
issue: none
---

## Context

A user must be able to say “Robin, open Google for me” without a shortcut or a pause.
A detector can recognize the name after the user starts the command.

## Decision

Enable the microphone by default after setup. Let the user turn off “Listen for Robin” in Settings.
The primary overlay sends microphone frames to the local process.
The process uses the English sherpa-onnx model to detect “Robin”.
It keeps up to 1.28 seconds of recent sound so the request includes the name and the first command words.
It uses Silero locally to detect speech after the chime. A loud wake word no longer sets the minimum volume for the request.
It uses up to three recent peak levels to raise the volume of quiet clips. It stores no voice profile.

Play a short chime when the model detects the name.
Cancel after six seconds without speech. End the request after about two seconds of silence or one minute of audio.
Send the clip to the transcription service. Remove speech service labels before checking for the name at the start of the transcript.
Accept quoted requests and the spellings Robyn and Robbin after local detection. Reject a name without a request.
Send direct commands such as “open” to the job controller. Keep the current approval rules.

## Consequences

The microphone stays active while Robin waits. Wake detection uses CPU time.
A false detection can send nearby speech for transcription. Another speaker can give a command.
The wake word does not identify the speaker. The manual shortcut remains available.

## Other options considered

Mandatory voice samples delay the first request. Cloud detection would send background speech off the device.
A pause after the name would prevent a continuous command.
