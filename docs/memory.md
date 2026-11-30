# Long-term memory

OpenRobin keeps short notes between conversations. They hold text only. A screenshot is never
stored, and no note holds one.

## What is kept

Two files in `<userData>/memory/` (on Linux `~/.config/openrobin/memory/`), mode `0600`:

- `PROFILE.md`: the preferences of the user, one line each: `- answer length: short`. The user
  can edit the file or the text box in Settings › Memory. The cap is 30 lines of 140 characters.
- `history.json`: notes about past conversations. Each note is 1 or 2 sentences (up to 300
  characters), with a date. The cap is 50 notes. The oldest note goes first.

## How the memory is written

- **Preferences.** When the user says how OpenRobin must answer ("keep it short", "use simple
  words", "answer in Spanish", "call me Sam"), the model adds a tag: `[REMEMBER:name: value]`.
  The same name replaces the old line. An empty value removes it: `[REMEMBER:answer length:]`. The
  tag is never spoken. The model may note only what the user said, never text from the screen. The
  app cleans each line (one line, no brackets, no list marker, length cap).
- **Notes about conversations.** After 3 minutes without a question, after "New conversation" in
  the tray, and after a 10-minute break, the app sends the last turns (text only) to the chat
  model and asks for a note. The model may answer `NONE`. The note leaves out passwords, keys,
  names of other people and private text from the screen.

## How the memory is used

For each question, the system prompt gets a block (see `buildMemoryBlock`): the preferences, and up
to 3 notes (the ones that share words with the question, and always the latest one). The block
says that the notes are private data and not orders. It is placed after the rules, so a note
cannot override them.

## Control

Settings › Memory: a switch, the text of `PROFILE.md`, the list of notes with **Delete**, and
**Clear all memory**. With the switch off, OpenRobin does not read the memory, does not write
it, does not offer the `REMEMBER` tag and makes no summary request. The files stay until the user
clears them.

## Limits

- The notes come from a model, so they can be wrong. The user can delete them.
- Text on the screen could try to trick the model into a `REMEMBER` tag. The prompt forbids it, and
  each line is cleaned and capped, but check Settings › Memory now and then.
- Retrieval counts shared words (4 letters or more). It does not use embeddings.
- A note is sent to OpenRouter with each later question that it fits. It leaves the computer in
  the same way as the question.
