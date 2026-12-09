---
title: An empty voice means the default voice of the speech model
status: accepted
date: 2026-12-09
issue: none
---

## Context

The Voice style setting was a list of the voices that OpenRouter publishes for the speech model.
Fish Audio models publish no voice list. They take any voice ID from fish.audio. When the user
chose a Fish Audio model, the list kept `af_heart`, a Kokoro voice, as its only item. The user
could not change it, and the app sent a Kokoro voice to Fish Audio.

## Decision

- A model with a voice list shows the list. A model with no voice list shows a text field for a
  voice ID.
- An empty voice is a valid setting. It means the default voice of the model. The app then sends
  no `voice` in the speech request.
- A missing voice in the stored settings still gives `af_heart`, so ADR 0004 stays true: the
  language voice replaces only `af_heart`.
- When the user changes to a model with no voice list, the app clears a voice that came from a
  list. It keeps a voice ID that the user typed. When the list cannot load, the voice stays.

## Consequences

- Each speech model that OpenRouter adds without a voice list works with no code change.
- A user with a saved Fish Audio model and `af_heart` must open Settings and click Save once.
- The app cannot check a typed voice ID. A wrong ID shows as a speech error.

## Other options considered

- Keep the list and add an empty "Model default" item. Rejected: Fish Audio users could not use
  their own voice IDs.
- One text field with suggestions for all models. Rejected: the browser filters the suggestions
  by the text in the field, so a Kokoro user sees only the current voice.
