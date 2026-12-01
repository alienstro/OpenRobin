---
title: The pairing limit refuses a new browser and replaces a browser of the same name
status: accepted
date: 2026-12-01
issue: https://github.com/alienstro/OpenRobin/issues/16
---

## Context

The app pairs at most 5 browsers. Before this change, the 6th pairing dropped the oldest browser
with no message. The old token stopped working with no warning. The Settings wait loop also never
ended, because the count of paired browsers did not change.

## Decision

- At the limit, the app refuses a new browser and sends a clear message. The pairing code stays
  valid, so the user can press **Unpair all** and try again.
- A browser with the same name replaces its old entry. The list holds no duplicate, and the
  replace does not count against the limit.
- The Settings wait loop compares the list itself, not only its length.

## Consequences

- No browser loses its pairing without the user knowing.
- Two profiles of the same browser have the same name. The later pairing replaces the earlier one.
  The extension now sends a more exact name (Brave, Edge, Chrome, Chromium browser) to reduce this.

## Other options considered

- Drop the oldest browser (the old behavior). Rejected: it breaks a paired browser in silence.
- Allow duplicates. Rejected: the list grows with dead tokens that the user cannot tell apart.
