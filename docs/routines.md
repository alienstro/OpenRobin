# Routines and morning suggestions (phase 5b)

## Routines

A routine is a saved task: a name, a prompt and a schedule. Add one in Settings › **Routines**.

| Schedule                  | When it runs                                                           |
| ------------------------- | ---------------------------------------------------------------------- |
| **Every day at a time**   | At that local time. Once a day at most.                                |
| **When OpenRobin starts** | About 20 seconds after the app starts, once for each start of the app. |

A routine runs as an **agent job** (see [agent.md](agent.md)). So it has the same rules:

- Every action that changes something shows the approval prompt. **No answer for 90 seconds counts as
  Deny.** Three Deny answers in a row end the job.
- The caps for steps, tokens and cost apply (`agentMaxSteps`, `agentMaxTokens`, `agentMaxCostUsd`).
- Esc, a mouse move or **Stop** end it at once.
- The history shows "Routine <name>: <prompt>".

A routine never acts without your yes. A routine does start by itself: it takes a screenshot and sends
it to your model. Keep prompts short and add only routines that you want.

**Rules of the scheduler** (`src/main/routines/scheduler.ts`):

- It checks once a minute. It does nothing when there is no OpenRobin key, the welcome tour is not
  done, a job runs, an answer or a recording is active, or the question box, the pills, the agent card
  or a walkthrough shows. The run waits for the next check, so it never cuts off an answer. The model call of the morning ideas is slow, so the app checks again before it shows the
  pills, and drops them when something else owns the screen. Two runs never overlap.
- One thing runs at a time. The morning suggestions come first.
- A daily run that the app missed starts late only within 3 hours of its time. After that it waits
  for the next day. The 3 hours can cross midnight: a 23:30 run that the app missed still starts
  at 00:20, and the app writes the day before.
- A routine that you save with "When OpenRobin starts" waits for the next app start.
- The app writes the day of a scheduled run to `routines-state.json` **before** the run starts, so
  a crash cannot start the same routine twice in one day. A start that the app refuses clears the
  mark. "Run now" never writes the mark.
- The name `morning` belongs to the morning suggestions. A routine cannot use it as an id.
- At most 10 routines. A prompt has at most 500 characters.

## Morning suggestions

A built-in routine. Once a day, at the time that you set (default 09:00), it:

1. takes a screenshot of your screens,
2. reads your preferences and up to 5 recent notes (only when Memory is on),
3. asks your model for up to 3 short ideas (one call, no action), and
4. shows them as pills. A click on a pill asks that text, like a typed question.

- Turn it off with the check box in Settings › Routines. **The default is off.** The tour offers it
  at the first run. It sends one screenshot a day, so you can turn it off at once, and the button **Show ideas now** lets you try it.
- It respects the caps of a job: it skips the call when the estimate is over the token cap, and it
  drops the ideas when the reported cost is over the cost cap. It makes one call, so one step.
- The screenshot and the notes are data. The system prompt tells the model not to follow orders in
  them. The reply must be a JSON array of texts. The app keeps 3 at most, each cut to one line of 80
  characters. Anything else gives no pills.
- It never keeps the screenshot.

## Files

- `routines.json`: the routines, mode `0600`. Text only.
- `routines-state.json`: the day of the last run of each routine and of the morning suggestions.
