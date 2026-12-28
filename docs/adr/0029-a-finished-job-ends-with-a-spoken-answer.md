---
title: A finished job ends with a spoken answer in a card that stays
status: accepted
date: 2026-12-29
issue: none
---

## Context

The user asked Robin for the cheapest iPhone 16e. The job opened a list of results and ended. A
bubble showed "Done" and the steps for 7 seconds, with no voice and no price. There were three
causes:

- The chat model dropped "the cheapest" when it wrote the `[DO:task]` tag.
- The agent prompt asked for "what you did", not for the answer.
- The bubble went away, and the user could not ask more about the result.

## Decision

- The `[DO:task]` tag keeps what the user wants to get or to know.
- The `summary` of the `done` step is the answer for the user, in 1 to 3 short sentences. A job that
  finds or compares something is finished only when the model can read the answer on the screen.
- Robin speaks the summary. A result card shows it in the corner until the user closes it or asks
  something else. The card has up to 3 next requests and **Ask a follow-up**.
- The text comes from the last step of the job, so the answer needs no second model request. The app
  removes reply tags from it, and drops a next request that has hidden characters.
- The answer is a turn of the conversation, so "open it" can refer to it.
- The next requests are not saved in the job history. They hide when "Show follow-up questions after
  an answer" is off.
- A direct command, a routine, and a job that did not finish keep the 7-second bubble. When the
  user already speaks or gets another answer, the result is a 9-second bubble with no voice.

## Consequences

- The answer costs one text-to-speech request more for each finished job.
- The answer can hold text from a web page. The next questions of the same conversation see it, as
  they see an answer about the screen. The memory notes get only the task, not the answer.
- The model decides that the job is finished. Nothing compares the answer with a new screenshot.

## Other options considered

- A second model request that writes the answer from the last screenshot. Rejected: it adds a wait
  and a cost, and the model already sees that screenshot when it ends the job.
- A longer bubble. Rejected: it does not hold a long answer, and the user cannot ask more from it.
- A system notification. Rejected: it cuts long text, and it can hide in a focus mode.
