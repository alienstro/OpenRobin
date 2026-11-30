# Walkthroughs

A walkthrough guides the user through a task with more than three steps, one step at a time.
The model gives a plan. The app then asks the model again for each step, on a fresh screenshot,
because the screen changes after each click.

## Protocol

1. The user asks "how do I ...". If the task needs more than three steps, the model says one
   short sentence and adds one plan tag:

   ```
   Let's do it together, step by step. [WALKTHROUGH:Export a PDF|Open the File menu|Choose Export|Pick PDF|Save the file]
   ```

   The body is `Title|goal 1|goal 2|...`. Use 2 to 15 goals. A goal is a short phrase (up to 100
   characters). The plan has no coordinates, because the screen will change. A goal cannot hold
   `]` or `|`. A plan with fewer than 2 goals is dropped. Only the first plan of a reply counts.

2. For each step, the app sends a new request with the plan, the sentences that it already said,
   the number of the step, and a new screenshot. It does not send the chat history. The model
   answers with one sentence and one marker, for example
   `Click the File menu. [POINT:42,18:File menu]`. A marker is `POINT`, `RING`, `BOX` or `ARROW`.
   Two special tags replace the sentence and the marker:

   | Tag             | Meaning                                                      |
   | --------------- | ------------------------------------------------------------ |
   | `[SKIP:reason]` | The screen already shows that this step is done. Go on.      |
   | `[FINISH:why]`  | The whole task is done. The model says one closing sentence. |

   The text after the colon is for the log. It is never spoken.

   The step is live as soon as its sentence is complete: **Next** and "next" work while the voice
   still talks, and the watcher starts when the marker is drawn.

3. The step card shows in the bottom-right corner: the title, "Step n of m", the sentence, a
   progress bar, **Stop** and **Next**. The marker stays on the screen until the step is done.

## When a step is done

| Way                 | How it works                                                                |
| ------------------- | --------------------------------------------------------------------------- |
| **Next** button     | Always works.                                                               |
| Voice or typing     | "next", "done", "continue", ... advance. "stop", "cancel", ... end it.      |
| Click on the target | X11 and macOS: a real click event (untested). Everywhere: inferred (below). |

Only the whole short phrase counts as a command, so "what is next to the save button?" is a
question. A command makes no model call.

**Inferred click (Wayland).** Wayland gives apps no global click events. While a step shows, the
watcher takes a small screenshot about every 1.5 seconds. It decides that the user clicked when the
pointer was on the target (within 60 px) and the screen then reacted in two frames in a row: the
target picture is gone, or at least 4% of the frame changed. A hover glow changes only a few
pixels. A scroll moves the target picture and does not count. The watcher runs only where a
screenshot shows no prompt (KDE with Spectacle, X11, macOS). Elsewhere use **Next** or say "next".

## Other rules

- **Stop** (card, tray, or voice) ends the walkthrough. A new question does not: the answer is
  given in the context of the step, and the card and the marker come back afterwards. If a
  question cuts in before the step text is complete, the step is asked again afterwards.
- The model sees the step in the system prompt of a side question, so it can answer
  "what does this button do?" and not start a second walkthrough.
- If the model cannot find the place, it says so with no marker. The user can press **Next**.
- A model error ends the walkthrough and shows the error.
- The state machine is `src/shared/walkthrough.ts` (`reduce`, `walkIntent`, `ClickWatcher`).
  The runner is `src/main/walk.ts`.
