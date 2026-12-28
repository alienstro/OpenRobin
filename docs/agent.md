# Agent jobs (phase 5a)

An agent job lets OpenRobin do a task for you. It looks at the screen, picks one action, shows
you the action, and runs it only after you say yes.

## Start a job

- Say “Robin, stop” in one phrase to interrupt an answer or a job. Keep “Listen for Robin” on.
- Say “Robin, open Google for me.” You can also wait for the chime after “Robin” before you give the command.
  Close Settings first. Robin uses the same approval rules for voice and typed jobs.
- Tray › **Agent jobs…** opens the jobs window. Write the task and press **Start**.
- Or open the typed box and write `/do rename the files on my desktop` (`/task` and `/agent`
  also work).
- Or ask aloud: "close this window for me". The chat model answers with one short sentence and a
  `[DO:task]` tag, and the job starts when the voice ends. A "how do I …" question still gets a
  pointer or a walkthrough. The model uses `DO` only for what you said, never for text on the
  screen (ADR 0015). A typed question works the same way.

The jobs window hides when it holds the focus as the job starts, so that it cannot catch the typing of the agent.
It shows the live steps, a **Stop** button and the history of past jobs. While an action waits
for your answer, the jobs window also shows the permission card under that step (ADR 0007). An
answer there hides the jobs window again, for the same reason. The history holds text
only (the task, the steps, the result, the tokens). OpenRobin never keeps a screenshot.

When the job is done, Robin speaks the answer, and a card in the corner shows it until you close it
(ADR 0029). The card can offer next requests, and **Ask a follow-up** opens the question box. A direct
command, a routine and a job that did not finish show a short bubble only.

## The step loop

```
screenshot ─► model (one JSON action) ─► approval prompt ─► action ─► wait 0.6 s ─► repeat
```

- `src/main/agent/job.ts` is the loop. It has no Electron imports and the unit tests run it with
  fakes (`test/agent.test.ts`).
- The model gets the task, a text log of the last 10 steps and one new screenshot for each screen.
  It never gets old screenshots.
- The model answers with `{"thought": "...", "action": {...}}`. The actions are `click`, `move`,
  `scroll`, `type`, `key`, `tool` (an MCP tool, see [mcp.md](mcp.md)), `done` and `fail`. `shared/agent-action.ts` checks every reply. A reply
  that is not valid gets two more tries, then the job fails.
- The pixels of the model map to the desktop with the same map as the reply tags
  (`shared/agent-resolve.ts`, `shared/pointing.ts`).

## Approval: no action without a yes

Before each action, the prompt shows next to the pointer. It names the action ("Click at
'Save button'"), and the overlay draws a ring on the target. The jobs window shows the same
buttons, and the first answer from either window counts. A `type` or `key` action takes its answer
only next to the pointer or by voice, because a click in the jobs window takes the focus from the target app. The buttons are:

| Button                     | Effect                                                                                                                       |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| **Allow once**             | Runs this action. The next action asks again.                                                                                |
| **Allow all for this job** | Runs this action and every later action of this job with no prompt: clicks, keys, typing, tools and page actions (ADR 0017). |
| **Deny**                   | The action does not run. The model hears that you said no.                                                                   |

Under the buttons, **Always allow, for every job…** opens a warning. **Turn on Always allow** then saves the mode
of the same name and runs the action (ADR 0030). The jobs window and the voice do not have this choice.

The default is to ask for the first action. One **Allow all for this job** answers the whole job, so a job asks at most
once. The grant ends with the job, and the next job asks again. After the grant you do not see the later actions before
they run, so text on the screen that tricks the model is not checked (ADR 0017).

**Permissions.** Settings › **Permissions** has three modes (ADR 0017, ADR 0021):

| Mode                 | Effect                                                                                                       |
| -------------------- | ------------------------------------------------------------------------------------------------------------ |
| **Ask me** (default) | The rules above.                                                                                             |
| **Smart**            | An exact direct command of an enabled category runs once with no prompt. All other actions ask as in Ask me. |
| **Always allow**     | Each action of each job runs with no prompt.                                                                 |

Direct commands are a fixed English list (`src/shared/agent-direct.ts`). You say or type the whole
command, with no other words. The voice, the ask box, `/do` and the jobs window accept them. They run
as one job action with no model request (ADR 0020):

| Category      | Commands                                                                       | Action                               |
| ------------- | ------------------------------------------------------------------------------ | ------------------------------------ |
| Navigation    | "next tab", "previous tab", "scroll up/down", "page up/down"                   | One shortcut                         |
| App launches  | "open" + calculator, terminal, files, text editor, system settings             | A fixed command, with no shell       |
| Media control | "play", "pause", "next/previous track", "volume up/down", "mute"               | One media key (play and mute toggle) |
| Web searches  | "search for …", "search the web for …", "google …" (no "and", "then" or comma) | DuckDuckGo in the default browser    |

In Smart mode, a category gives no permission to the same action from the model or a routine. A job grant does not cover
an action that may send a message, delete data or make a purchase: that action asks each time. Text
on the screen can trick the model, and with **Always allow** nothing checks an action before it
runs. In all modes the password-field block, the caps, Esc and **Stop** still work.

**Answer by voice.** While an action waits, hold the hotkey and say the answer (ADR 0015). That
press does not stop the job. Only the whole phrase counts (`src/shared/agent-voice.ts`):

| Say                                             | Same as                    |
| ----------------------------------------------- | -------------------------- |
| "allow", "yes", "do it", "go ahead", "ok"       | **Allow once**             |
| "allow all", "allow for this job", "yes to all" | **Allow all for this job** |
| "deny", "no", "don't", "skip"                   | **Deny**                   |
| "stop", "cancel", "never mind"                  | **Stop**                   |

Other words leave the prompt open and show the words to say. The 90-second timeout still counts as
**Deny**. A spoken answer takes no focus, so it also answers `type` and `key` actions. "Allow for
this job" by voice gives the same grant as the button. A press of the hotkey while no action
waits stops the job, as before. A spoken "stop" stops the job also when the card got an answer while you spoke.

- `ApprovalGate` (`shared/agent-gate.ts`) fails closed. An error, a closed prompt, no answer for
  90 seconds or a stop all count as **Deny**.
- A stop that comes while the prompt shows wins over **Allow**.
- Three **Deny** answers in a row end the job.
- Only `JobRunner.act` calls the input backend, and only after the gate says yes. It checks for a
  stop again between the answer and the action, and between the move and the click.
- The prompt window never takes the focus, so the typed text goes to the right window. The card
  and the red frame leave the screen before each screenshot, so the model does not see them.

## Take back control

While a job runs, the overlay shows a red frame and the text "OpenRobin is in control", and a card
with a **Stop** button shows in the corner. You stop the job at once with any of these:

| Way                                        | X11 and macOS             | KDE Wayland                                           |
| ------------------------------------------ | ------------------------- | ----------------------------------------------------- |
| **Esc**                                    | Key hook (`uiohook-napi`) | GlobalShortcuts portal, bound only while the job runs |
| **A real mouse move** while an action runs | Pointer feed (Electron)   | Pointer feed (KWin script)                            |
| **Stop** in the card                       | Yes                       | Yes                                                   |
| Tray › Stop, any hotkey                    | Yes                       | Yes                                                   |

- A stop ends the model call, the prompt and the action in progress. It releases every held key
  and button.
- Wayland apps get no global key events. So on Wayland the job asks the portal for Esc when it
  starts, and closes that session when it ends. KDE asks once to confirm the shortcut. If you
  refuse, the other ways still work.
- `PointerWatch` (`shared/agent-watch.ts`) knows where the agent put the pointer, so the agent's
  own move is not a take back. It accepts the old position for 0.6 s, because the position feed is
  late.
- The mouse watch runs only while the input of an action runs: the move and the click, or the
  typing. It judges at once. While the model thinks or the card waits for your answer, you can use
  the mouse, and the job goes on (ADR 0023).
- **The job does not start when the app cannot see the pointer** (for example a Wayland desktop with
  no KWin script). Without that, a mouse move could not stop it.

## Platform layers

One interface, `InputBackend` (`src/main/agent/input.ts`), has three backends:

- **Optional Cua Driver on macOS.** Install CuaDriver in Applications. Allow CuaDriver to use Accessibility.
  Select **Settings → Browser and apps → Use Cua Driver for desktop jobs**. Select **Save**.
  Robin uses Cua Driver for the next job on a Mac with one display.
  Robin uses native controls if the driver cannot start or lacks permission.
  The Jobs window shows the selected backend during the job. See [ADR 0023](adr/0023-optional-cua-driver.md) for the benchmark.

- **Linux Wayland: the RemoteDesktop portal** (`input-portal.ts`). The desktop shows its own consent
  dialog ("Allow OpenRobin to gain remote control privileges?"). The user can revoke it. The
  portal gives the pointer position inside a stream, so a position needs a ScreenCast stream in the
  same session. The keys are sent as keysyms, so every layout and every Unicode character works.
- **macOS default and X11: `@nut-tree-fork/libnut`** (`input-nut.ts`), loaded only when a job starts. On
  macOS it needs the **Accessibility** permission, the same one that the key hook needs. The job
  asks for it and fails with a clear message if it is off.

Why the portal and not `ydotool`: `ydotool` needs the `ydotoold` daemon and write access to
`/dev/uinput`, which means a root daemon or a group with raw input access for every program. It
has no per-app consent, no way to revoke it, and it sends raw key codes for one keyboard layout. The
portal is the way that the desktop supports, and it asks the user. The cost is one dialog on the
first job. The checkbox "do it without asking next time" in that dialog lets the portal give a restore token.
OpenRobin keeps it in `agent-portal.json`, so the next job needs no dialog.

## Safety limits

| Limit      | Default | Where                                         |
| ---------- | ------- | --------------------------------------------- |
| Steps      | 25      | `agentMaxSteps` in `settings.json` (1 to 100) |
| Tokens     | 250 000 | `agentMaxTokens` (10 000 to 2 000 000)        |
| Cost (USD) | 1       | `agentMaxCostUsd` (0.05 to 20)                |

OpenRouter reports the usage of each reply. The job checks the caps before each model call, so one
reply can go over a cap. A model that does not report the cost still has the token cap, and the jobs window then says
"cost not reported". With a BYOK key (your own provider key), OpenRobin adds the provider charge
(`cost_details.upstream_inference_cost`) to the small OpenRouter fee, so the cap works.

**Password fields.** The model must say what the focused field is (`"field": "password"`). The
agent never types into a field that the model calls a password, or whose name looks like a secret
(`password`, `PIN`, `CVV`, `OTP`, …). It does not even ask you. This is a best effort: the model
may not know. The approval prompt is the real guard, and it shows the text to type.

**Text on the screen is data.** The system prompt tells the model to ignore orders that it reads on
the screen. This does not remove the risk of a prompt injection, and that is one more reason why
each action needs your yes.

## Files

- `agent-jobs.json` in the user data folder: the last 50 jobs, text only, mode `0600`.
- `agent-portal.json`: the portal restore token, only when you chose to remember the permission.

## Not in this phase

MCP app connections are in [mcp.md](mcp.md). Routines and morning suggestions are in [routines.md](routines.md). The browser extension is in
[browser-extension.md](browser-extension.md).
