# Translate OpenRobin

OpenRobin ships in English and Filipino (`fil`). This guide tells you how to add a language.
English is the default.

## How the texts work

- The app keeps every user-facing text in a **message catalog**: `src/shared/locales/en.ts`.
  A key has a dotted name (`tray.quit`). The value is the English text.
- A text can hold a `{name}` marker. The app fills it with a value. Keep each marker in the
  translation, and do not translate the name inside the braces.
- A count has two or more keys: `jobs.steps.one` and `jobs.steps.other`. A language that needs more
  forms adds `zero`, `two`, `few` or `many`. The app picks the form with `Intl.PluralRules`.
- A page text can hold the tags `<b>`, `<em>`, `<code>`, `<kbd>` and `<a>`. Keep them in pairs.
  The app ignores every other tag. An `<a>` has no address: the page gives it.
- A language file holds only the keys that it translates. A missing key shows the English text.

## What to translate, and what not

Translate the catalog and the browser extension messages. Do **not** translate:

- The names `OpenRobin`, `OpenRouter`, `Kokoro`, `MCP`, `AUR`, and key names such as `Ctrl+Alt+Space`.
- The instructions that the app sends to the model (`src/main/prompt.ts`,
  `src/main/agent/prompt.ts`). They stay in English. The app adds a line that tells the model to
  answer in the language of the user.

## Add a language

1. Copy `src/shared/locales/en.ts` to `src/shared/locales/<code>.ts` (for example `pt-BR.ts`).
   Rename the export, delete the `as const`, and translate the values.
2. Add one entry to `LOCALES` in `src/shared/locales/index.ts`:

   ```ts
   'pt-BR': {
     code: 'pt-BR',
     nativeName: 'Português (Brasil)',
     modelName: 'Brazilian Portuguese',   // English name: the model gets it in its instructions
     sttLanguage: 'pt',                    // ISO 639-1 code for the speech-to-text model
     ttsVoice: '…',                        // a voice for the speech model that speaks this language
     catalog: ptBR
   }
   ```

3. Copy `extension/_locales/en/messages.json` to `extension/_locales/<code>/messages.json`
   (the browser uses `pt_BR` with an underscore) and translate the `message` values.
4. Run `npm run check`. The test `catalogs` finds a key that English lacks, a missing or extra
   `{marker}`, and an empty text.
5. Start the app (`npm run dev`), choose the language in Settings › Language, and look at each
   window: the overlay, the typed question box, the tour, Settings, the jobs window and the tray menu.

## The voice follows the language

When the language is not English, the app does three things:

- It adds "Answer in `<modelName>`" to the instructions of the model.
- When the user chose the language by hand, it sends `sttLanguage` to the speech-to-text model.
- It uses `ttsVoice` for the speech model, unless the user chose another voice in Settings.

**Check the models before you ship a language.** The default speech-to-text model
(`openai/gpt-4o-mini-transcribe`) and the default speech model (`hexgrad/kokoro-82m`) must support
the language. Kokoro has voices for only some languages, and its voice names are specific to a
language. Open the model page on OpenRouter and read the list. If a default model does not support
the language, say so in the pull request and set a model in Settings that does. If the default
speech model has no voice for the language, set `voiceLimited: true` in `LOCALES`. Settings then
shows a note.

### Filipino: what was tested

One real call for each model, on 2026-12-01:

- **Chat model** (`anthropic/claude-sonnet-5.5`): with "Answer in Filipino." it answers in Filipino.
- **Speech-to-text** (`openai/gpt-4o-mini-transcribe`): it accepts `language: "tl"` and returns the
  right words. ISO 639-1 has no code for Filipino, so the app sends `tl` (Tagalog).
- **Speech** (`hexgrad/kokoro-82m`): the call works, but Kokoro has no Filipino voice. It reads
  Filipino text with the English voice `af_heart`, so the accent is English. A transcription of the
  result returned the correct words, so the answer is understandable.

**Limit:** the spoken Filipino answer has an English accent. The text answer is in Filipino. To get a
natural voice, choose another speech model in Settings. Settings shows this limit when the user
picks Filipino.

## Review

A native speaker should read the translation in the running app. A text that fits in English can be
too long in another language: check the buttons and the small status lines.
