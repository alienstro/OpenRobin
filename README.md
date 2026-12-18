<h1 align="center">OpenRobin</h1>

<p align="center">
  <a href="https://github.com/alienstro/OpenRobin/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/alienstro/OpenRobin/actions/workflows/ci.yml/badge.svg"></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue"></a>
  <img alt="Platforms: Linux and macOS 14+" src="https://img.shields.io/badge/platform-Linux%20%7C%20macOS%2014%2B-lightgrey">
  <a href="https://github.com/alienstro/OpenRobin/releases"><img alt="Latest release" src="https://img.shields.io/github/v/release/alienstro/OpenRobin"></a>
</p>

<p align="center"><b>An open-source AI buddy next to your cursor. It looks, talks and points.</b></p>

<p align="center">
  <a href="docs/media/openrobin-demo.mp4"><img src="docs/media/openrobin-demo.gif" width="720" alt="OpenRobin answers a spoken and a typed question about a GitHub page, marks the answer with hand-drawn rings, guides a bug report step by step, and clicks the Issues tab after the user says allow all"></a>
  <br><sub>A preview GIF. Select it to watch the 68 s demo video (MP4, no audio), a real recording at 1.5× speed. The video source is in <code>docs/video/</code>.</sub>
</p>

OpenRobin lives next to your cursor on Linux and macOS. Hold a hotkey and talk, or type. It looks
at all your screens, answers out loud while the text still streams in, and marks places on the
screen with rings, boxes, arrows and lines. It can guide you step by step and do small tasks for
you, but each action waits for your yes. Every model call goes through
[OpenRouter](https://openrouter.ai) with **your own key**, with no server in between. So you can
use any vision model that OpenRouter has. Inspired by [farzaa/clicky](https://github.com/farzaa/clicky)
(macOS only), with its own name and look.

> **Status: preview (v0.1.1).** Tested on KDE Plasma 6 (Wayland) and on macOS 27.2.
> This README describes `main`. Some features, such as agent jobs by voice and your own hotkeys,
> are newer than the last release. See [docs/platform-notes.md](docs/platform-notes.md) for what
> is verified where.

## Try it in 60 seconds

You need an [OpenRouter key](https://openrouter.ai/keys), and Linux (x86_64 or arm64) or macOS 14+.
Download from the [releases page](https://github.com/alienstro/OpenRobin/releases):

```sh
# Linux
chmod +x OpenRobin-*-x86_64.AppImage
./OpenRobin-*-x86_64.AppImage
```

On macOS, open the `.dmg` and move **OpenRobin** to Applications. The app has no Apple
signature, so right-click it and choose **Open** on the first start.

The welcome tour opens. Paste your key, press **Test key**, and follow the steps. Full steps for
Linux, Arch (AUR), macOS, Wayland shortcuts and the browser extension:
[docs/install.md](docs/install.md).

**No key yet?** Run it from source against a fake OpenRouter that costs nothing:

```sh
git clone https://github.com/alienstro/OpenRobin.git && cd OpenRobin && npm install
node scripts/mock-openrouter.mjs &
OPENROBIN_OPENROUTER_URL=http://127.0.0.1:8787/api/v1 OPENROUTER_API_KEY=mock npm run dev
```

## How it works

![The OpenRobin overlay marks a field, a button, a word and a path on the screen](docs/shots/ui-annotations.png)

```mermaid
flowchart LR
  A[Hold the hotkey and talk,<br>or type a question] --> B[Speech to text<br>/audio/transcriptions]
  B --> C[Capture every screen]
  A -. typed .-> C
  C --> D[Vision model, streamed<br>/chat/completions]
  D --> E[Speak each sentence<br>/audio/speech]
  D --> F[Draw the tags on the overlay<br>POINT, RING, BOX, ARROW, LINE]
  E --> G[Caption bubble and<br>follow-up questions]
  F --> G
```

The model puts tags such as `[POINT:x,y:label:screenN]` and `[RING]` in its text. OpenRobin
removes them from the voice and draws them when the voice reaches them. Press the hotkey again
while it talks, and it stops at once and listens. See [docs/architecture.md](docs/architecture.md).

## Features

- **Voice in, voice out.** Hold **Ctrl+Alt+Space** (on a Mac, **Ctrl+Option**) and talk. It speaks
  sentence by sentence while the answer arrives.
- **Typed questions.** Tap **Ctrl twice** to open a text box next to the robin.
- **Marks on the screen.** Rings, boxes, arrows, lines and hand-drawn doodles show where to look.
  See [docs/annotation-tags.md](docs/annotation-tags.md).
- **Several screens.** It sends each screen as its own image. Screen 1 holds the pointer.
- **Walkthroughs.** For a "how do I ..." task, it shows one step at a time with **Next** and
  **Stop**, and it looks at the screen again before each step. See [docs/walkthrough.md](docs/walkthrough.md).
- **Pinned marks.** A ring or box stays on its target when the window scrolls or moves. See
  [docs/pinned-annotations.md](docs/pinned-annotations.md).
- **Follow-up questions.** After an answer, 2 or 3 short questions show next to the robin. You
  can close them or turn them off.
- **Memory.** Short text notes about your preferences and past chats, never a screenshot. View,
  edit, clear or turn it off in Settings. See [docs/memory.md](docs/memory.md).
- **Agent jobs.** Ask "close this window for me". It does one action at a time, and each action
  waits for your yes. See [docs/agent.md](docs/agent.md).
- **Apps (MCP).** Connect MCP servers in Settings › Apps. The agent can call their tools after your
  yes. See [docs/mcp.md](docs/mcp.md).
- **Routines.** Save a prompt with a daily time or "on app start". Once a day it can also suggest
  up to 3 ideas. See [docs/routines.md](docs/routines.md).
- **Browser extension.** For Chromium and Firefox. The agent reads the page that you look at, and
  clicks or types only after your yes. See [docs/browser-extension.md](docs/browser-extension.md).
- **Updates.** The Linux AppImage updates itself after your yes. The Mac app shows a link to the
  new release. See [docs/install.md](docs/install.md#updates).
- **Languages.** English ships first, and each text is in a message catalog. See
  [docs/translating.md](docs/translating.md).
- **First-run tour.** It checks the key, the microphone, screen capture and the shortcuts, and
  asks a demo question.

## Keys and controls

| Action                    | Linux                                | macOS                                |
| ------------------------- | ------------------------------------ | ------------------------------------ |
| Talk                      | Hold **Ctrl+Alt+Space**              | Hold **Ctrl+Option**                 |
| Type a question           | Tap **Ctrl** twice                   | Tap **Ctrl** twice                   |
| Stop the voice and listen | Press the talk key again             | Press the talk key again             |
| Stop an agent job         | **Esc**, **Stop**, or move the mouse | **Esc**, **Stop**, or move the mouse |

Change the keys in Settings › Talking and Settings › Typing. On Wayland, apps get no global key
events: use the portal shortcut **Ctrl+Alt+A** or the tray menu to type. See
[docs/install.md](docs/install.md).

The idle reminder at the bottom right shows the talk key. To hide it, clear Settings › Talking ›
Appearance › **Show keyboard shortcut reminder**. The keys continue to work.

## Agent jobs

| Control                            | What it does                                             | Why                                                                     |
| ---------------------------------- | -------------------------------------------------------- | ----------------------------------------------------------------------- |
| **Allow once**                     | Runs this one action                                     | You see each action before it runs                                      |
| **Allow all for this job**         | Runs this action and the rest of this job with no prompt | A long task does not need a yes for each click. The next job asks again |
| Say "allow" or "allow all"         | Answers the prompt by voice while you hold the hotkey    | Your hands can stay on your work                                        |
| **Esc**, **Stop**, or a mouse move | Stops the job at once                                    | You can always take back control                                        |
| Caps                               | Limits the steps, tokens and cost of each job            | A job cannot run without end                                            |

## Connect apps (MCP)

OpenRobin is an MCP client. In Settings › Apps, add an MCP server: a command, or an address with
OAuth or a token. Each tool call shows the tool and all its arguments, and waits for your yes. You
can trust the read-only marks of one server, and then its read-only tools run with no question.
See [docs/mcp.md](docs/mcp.md).

## Use any model

All three jobs go through OpenRouter, so you can choose any model that it has in Settings.

| Job            | Default model                           | OpenRouter endpoint           |
| -------------- | --------------------------------------- | ----------------------------- |
| See and answer | `anthropic/claude-sonnet-5.5`           | `/chat/completions`, streamed |
| Hear           | `openai/gpt-4o-mini-transcribe`         | `/audio/transcriptions`       |
| Speak          | `hexgrad/kokoro-82m` (voice `af_heart`) | `/audio/speech`               |

## Why it feels fast

- **It speaks while the answer streams.** The first sentence goes to the voice model before the
  model writes the rest.
- **It draws as it speaks.** Each mark shows when the voice reaches it, not after the full answer.
- **You can cut in.** Press the hotkey while it talks, and it stops at once and listens.
- **Measured:** from a typed question to the first spoken word, the median was **4.7 s** (5 runs,
  3.8 to 5.1 s). The first text arrived after a median of **1.6 s**. Test on 2026-12-17 on macOS
  27.2 with `anthropic/claude-sonnet-5.5` and the voice model `fish-audio/s3-pro`, through
  OpenRouter. The default voice model can give other times.

## OpenRobin compared

|                         | OpenRobin                                 | Clicky (open-source repo)                                     | HeyClicky              |
| ----------------------- | ----------------------------------------- | ------------------------------------------------------------- | ---------------------- |
| Open source             | Yes, MIT                                  | Yes, MIT                                                      | No                     |
| Platforms               | Linux, macOS 14+                          | macOS 14.2+                                                   | Mac, Windows 10 and 11 |
| Models                  | Any model on OpenRouter                   | Anthropic (answers), AssemblyAI (hearing), ElevenLabs (voice) | Not listed             |
| Keys and servers        | One OpenRouter key, no server             | Three keys and your own Cloudflare Worker                     | Not listed             |
| Agent that acts for you | Yes, after your yes                       | Not listed                                                    | Not listed             |
| Price                   | Free app; you pay OpenRouter for your use | Free code; you pay the three APIs                             | Free download          |

Details for other products as of December 2026, from the
[clicky README](https://github.com/farzaa/clicky). Clicky is the open-source code that HeyClicky
grew out of.

## Annotation tags

The model draws with tags in its answer. The full grammar is in
[docs/annotation-tags.md](docs/annotation-tags.md).

| Tag                         | Draws                                              |
| --------------------------- | -------------------------------------------------- |
| `[POINT:x,y:label:screenN]` | The robin flies to the spot and draws a ring there |
| `[RING:...]`, `[BOX:...]`   | A ring, or a highlight box, with no flight         |
| `[ARROW:...]`, `[LINE:...]` | An arrow or a line from one point to another       |
| `[SUGGEST:question]`        | A follow-up question pill                          |

## Safety

- **Your key stays with you.** It is stored encrypted (AES-256-GCM) in the app data folder, with a
  key file that only your user account can read. It is only sent to openrouter.ai. OpenRobin never
  uses the OS keychain.
- **No telemetry.** OpenRobin sends nothing to its makers. It talks only to OpenRouter, to the MCP
  servers that you add, and to GitHub for the update check (which you can turn off).
- **Screenshots do not stay.** They are processed in memory or a temp folder and deleted at once.
  Memory notes are text only.
- **Each action waits for your yes.** Agent jobs, MCP tool calls and browser actions ask first.
  A routine with no answer counts as No.
- **You can always stop it.** Esc, **Stop**, or a mouse move stops an agent job at once.
- **The browser extension has no open port.** It uses native messaging and a pairing code, and it
  never reads or fills a password field.

## FAQ

**Which key do I need?** One [OpenRouter key](https://openrouter.ai/keys). OpenRobin uses it for
the answers, the hearing and the voice.

**What leaves my computer?** Your question, the screenshots of your screens and the memory notes
that fit the question go to OpenRouter. Nothing goes to the makers of OpenRobin.

**What does it cost?** The app is free. You pay OpenRouter for the models that you use. To try it
without cost, use the mock server in [Try it in 60 seconds](#try-it-in-60-seconds).

**Can it click or type without me?** Only after your yes. **Allow all for this job** lets one job
run without more prompts, and the next job asks again. Esc stops it at once.

**Why does macOS block the first start?** The app has no Apple signature yet. Right-click
**OpenRobin** and choose **Open**. Each new Mac build has a new signature, so allow the
permissions again after an update.

**Why does push-to-talk not work on Wayland?** The shortcut portal needs a desktop file. Make it
once with the steps in [docs/install.md](docs/install.md).

**Which desktops work?** OpenRobin is tested on KDE Plasma 6 on Wayland, and on macOS 14+. See
[docs/platform-notes.md](docs/platform-notes.md) for other desktops and what is verified where.

## Roadmap

- A signed Mac app, so that macOS keeps the permissions after an update.
- One shared look for all app windows ([#27](https://github.com/alienstro/OpenRobin/issues/27)).
- Keep the welcome tour open when a step needs a restart ([#44](https://github.com/alienstro/OpenRobin/issues/44)).
- Clear errors when a model returns an empty answer ([#55](https://github.com/alienstro/OpenRobin/issues/55)).
- New screenshots of the current look in the docs ([#33](https://github.com/alienstro/OpenRobin/issues/33)).

## Contributing

Pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md), and run `npm run check`
before you open one.

## License

MIT, see [LICENSE](LICENSE). Inspired by [farzaa/clicky](https://github.com/farzaa/clicky) (MIT).
