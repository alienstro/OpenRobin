---
title: Keep native desktop controls as the default and offer Cua Driver on macOS
status: accepted
date: 2026-12-28
issue: none
---

## Context

Robin must respond quickly to commands such as “Robin, open Google for me.”
We compared libnut with Cua Driver 0.22.0 on one Mac with a single Retina display.
We measured the time for each action after startup. We used one MCP connection for all Cua actions in each test.

| Action                                  | Samples per backend | Native median | Cua median |
| --------------------------------------- | ------------------: | ------------: | ---------: |
| Read the pointer position               |                  20 |      0.001 ms | 226.104 ms |
| Move the pointer and check its position |                  10 |     11.795 ms | 301.920 ms |
| Type 60 characters and check the field  |                   5 |        573 ms |   1,451 ms |

The pointer test alternated between two positions one logical pixel apart. It excluded one warm-up action per backend.
The text test used an empty Electron field and ten copies of “Robin ”.
The native test used Robin’s 8 ms character delay. The Cua test set delay_ms to zero.
These measurements exclude speech recognition, model calls, permission prompts and the delay after each agent action.
They apply to desktop input on this Mac. They do not measure browser automation or complete jobs.

## Decision

Robin uses native controls by default. A Mac user can select Cua Driver in Settings.
Robin uses one driver connection per job. It sends only desktop input commands after the existing approval checks.
The driver takes desktop coordinates in pixels. Robin converts logical points with the primary display scale.
Use native controls for multiple displays until tests verify the coordinate conversion across displays.

## Consequences

Robin can select native controls before the first action if Cua cannot start or lacks permission.
Robin never retries an uncertain Cua action through native controls. A retry could duplicate a click or text.
Stop cancels the client request. The driver can still complete an action that it already received.
The wake word and the browser extension work independently of this choice.

## Other options considered

Cua as the default would increase the time for each action in this test.
Native controls alone would prevent users from selecting an installed Cua Driver.
