<h1 align="center">OpenRobin</h1>

<p align="center">
  <a href="https://github.com/alienstro/OpenRobin/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/alienstro/OpenRobin/actions/workflows/ci.yml/badge.svg"></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue"></a>
  <img alt="Platforms: Linux and macOS 14+" src="https://img.shields.io/badge/platform-Linux%20%7C%20macOS%2014%2B-lightgrey">
  <a href="https://github.com/alienstro/OpenRobin/releases"><img alt="Latest release" src="https://img.shields.io/github/v/release/alienstro/OpenRobin"></a>
</p>

<p align="center"><strong>Ask about your screen. OpenRobin points to the answer and talks you through the next step.</strong></p>
<p align="center">
  <a href="https://github.com/alienstro/OpenRobin/releases/latest"><strong>Download for macOS or Linux</strong></a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="docs/install.md">Installation guide</a>
</p>

<p align="center">
  <a href="docs/media/openrobin-demo.mp4"><img src="docs/media/openrobin-demo.gif" width="720" alt="Animated preview of OpenRobin answering questions and pointing to controls on GitHub."></a>
  <br>
  <a href="docs/media/openrobin-demo.mp4"><strong>▶ Watch the full demo</strong></a> · 68 seconds · No audio
</p>

## How it works

1. **Ask by voice or text.** OpenRobin sends your question and a screenshot of each display to a vision model through [OpenRouter](https://openrouter.ai/).
2. **Follow the marks.** Robin circles the control and reads the first sentence while the model completes the answer.
3. **Choose the next step.** Select **Next** and Robin checks the screen again. Select **Stop** to end the [walkthrough](docs/walkthrough.md).

<p align="center">
  <a href="docs/media/openrobin-demo.mp4"><img src="docs/shots/guide-issues.png" width="800" alt="OpenRobin circles the Issues tab on GitHub and explains where to click to report a bug."></a>
</p>

Want Robin to click for you? Ask it to start an [agent job](#agent-jobs). You control which actions need approval.

## Try it in 60 seconds

Download the [latest release](https://github.com/alienstro/OpenRobin/releases/latest) for your processor. You need an [OpenRouter API key](https://openrouter.ai/keys). OpenRouter usage can cost money.

- **macOS 14 or later** — Open the DMG for Apple silicon or Intel. Drag OpenRobin to Applications. The app has no Apple signature. See the [installation guide](docs/install.md) if macOS blocks it.
- **Linux** — Download the x86_64 or arm64 AppImage. Give the file permission to run, then open it.

Paste your key into the welcome tour. Select **Test key** and follow the prompts. Open a GitHub repository and ask, “Where do I report a bug?”

**Say “Robin, open Google for me.”** You can also say “Robin,” wait for the chime, and ask a question.
Pause for about two seconds to finish. Robin uses your agent permissions for commands.

The microphone listens for “Robin” on your device by default after setup.
After the chime, OpenRobin sends the spoken request to OpenRouter for transcription.
The clip includes up to 1.28 seconds before the chime. A false detection can include nearby speech.
If you stay silent after the name, Robin cancels after six seconds.
To use only the shortcut, turn off **Settings → Voice and keys → Listen for “Robin”** and select **Save**.
Close Settings to resume hands-free use.

| Action                    | macOS                         | Linux                         |
| ------------------------- | ----------------------------- | ----------------------------- |
| Talk                      | Hold **Ctrl+Option**          | Hold **Ctrl+Alt+Space**       |
| Type a question           | Tap **Ctrl** twice            | Tap **Ctrl** twice            |
| Interrupt a spoken answer | Press the talk shortcut again | Press the talk shortcut again |

Change the shortcuts in **Settings → Voice and keys**. To hide the reminder, turn off **Settings → On screen → Show keyboard shortcut reminder**.

See [platform notes](docs/platform-notes.md) for Wayland support and [installation and updates](docs/install.md#updates) for update options.

## Agent jobs

Open **Settings → Permissions** to choose how Robin handles actions.

| Mode                 | When Robin asks                                                                                            |
| -------------------- | ---------------------------------------------------------------------------------------------------------- |
| **Ask me** (default) | Approve one action with **Allow once** or the rest of the job with **Allow all for this job**.             |
| **Smart**            | Robin skips the prompt for exact commands in categories you enable. Other actions follow the Ask me rules. |
| **Always allow**     | Robin runs actions across jobs without an approval prompt.                                                 |

With **Smart**, enable **Navigation** and say “next tab.” Robin can switch tabs locally without a vision model call. Voice input still uses cloud transcription.

<p align="center">
  <img src="docs/shots/smart-permissions.png" width="640" alt="Smart permissions in Settings with options for navigation, app launches, media controls and web searches.">
</p>

You can also turn on **Always allow** from the prompt, after a warning. When a job is done, Robin tells you the answer and keeps it on the screen.

Press **Esc** or select **Stop** to end a job. You can also move the mouse while Robin performs an action. Read the [agent guide](docs/agent.md) for voice approvals and job limits.

## More ways to use Robin

- **Keep your place.** [Pin a mark](docs/pinned-annotations.md) to a target when you scroll or move a window.
- **Work in a browser.** Use the [browser extension](docs/browser-extension.md) to read a page or interact with its controls.
- **Connect apps.** Add [MCP servers](docs/mcp.md) in Settings so Robin can use their tools.
- **Repeat a task.** Save a prompt as a [routine](docs/routines.md).
- **Control what Robin remembers.** Review, edit, or clear [memory notes](docs/memory.md) in Settings.

## Privacy and models

OpenRobin sends requests directly to OpenRouter with your key. Screen questions can include all displays and relevant memory notes. Close sensitive windows before you ask. OpenRobin does not keep a screenshot history.

You can change these default models in Settings.

| Task                             | OpenRouter model                               |
| -------------------------------- | ---------------------------------------------- |
| Understand the screen and answer | `anthropic/claude-sonnet-5.5`                  |
| Transcribe speech                | `openai/gpt-4o-mini-transcribe`                |
| Speak the answer                 | `hexgrad/kokoro-82m` with the `af_heart` voice |

<details>
<summary>How soon does Robin speak?</summary>

In five tests on macOS 27.2, the median time to the first text was 1.6 seconds. The median time to the first spoken word was 4.7 seconds. The tests used typed questions, Claude Sonnet 5.5 and `fish-audio/s3-pro` on December 17, 2026. Results can differ with the default voice.

</details>

## Run from source

Try the app without a key or API charges. The mock server returns sample answers.

```sh
git clone https://github.com/alienstro/OpenRobin.git
cd OpenRobin
npm install
node scripts/mock-openrouter.mjs &
OPENROBIN_OPENROUTER_URL=http://127.0.0.1:8787/api/v1 OPENROUTER_API_KEY=mock npm run dev
```

## Contributing

Read the [contribution guide](https://github.com/alienstro/OpenRobin/blob/main/CONTRIBUTING.md) and run `npm run check` before you open a pull request.

[Architecture](docs/architecture.md) · [Annotation tags](docs/annotation-tags.md) · [Translations](docs/translating.md) · [Demo source](docs/video/)

## License

[MIT](LICENSE). [farzaa/clicky](https://github.com/farzaa/clicky) inspired OpenRobin.
