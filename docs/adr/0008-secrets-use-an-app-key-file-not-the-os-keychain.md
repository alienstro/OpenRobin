---
title: Secrets use an app key file, not the OS keychain
status: accepted
date: 2026-12-09
issue: 'none (owner decision on 2026-12-09)'
---

## Context

OpenRobin stored the OpenRouter key and the MCP tokens with Electron `safeStorage`. On macOS,
`safeStorage` keeps its encryption key in the Keychain as "OpenRobin Safe Storage". The app has an
ad-hoc signature (`TeamIdentifier=not set`), so each new build is a different app for macOS, and
the Keychain asks the user for access after each install. On Linux with no KWallet or GNOME
Keyring, `safeStorage` has no backend, and the app refused to store the key.

OpenBot, a signed Electron app (`TeamIdentifier=ZTRDTUL87R`), uses `safeStorage` where it works
and has an app key file only for Linux with no keyring. Its signature stops the repeated prompt.
OpenRobin has no signing certificate.

The owner decided: no keychain prompt on any system, and the secrets stay encrypted.

## Decision

- All secrets use one key file, `secret.key` in the app data folder: 32 random bytes, mode
  `0600`, made one time with a temporary file and a link, so two starts cannot race.
- Each secret is sealed with AES-256-GCM: a 4-byte format header (`ORK1`), a random 12-byte IV,
  the 16-byte tag, then the encrypted text (`src/main/file-cipher.ts`).
- No main-process file uses `safeStorage`. A test fails if one does.
- Chromium inside Electron also keeps its cookie key in the OS keychain. The app starts it with
  `use-mock-keychain` on macOS and `password-store=basic` on Linux, so Chromium never asks for
  the keychain either. Windows uses DPAPI, which never shows a prompt.
- The OpenRouter key moves to `openrouter-key.bin`. The app never reads the old keychain-encrypted
  `openrobin.key`, because that read prompts. It deletes that file when a new key is saved.
- A damaged key file is never replaced, because a new key would make every stored secret
  unreadable. The app then shows the "cannot read or make secret.key" message.

## Consequences

- No system prompt on macOS, Linux or Windows, and Linux with no keyring can store secrets.
- The protection is the file rights of the user account. A program that runs as the same user can
  read the key file and the secrets. The encryption protects a secrets file that is copied alone,
  such as in a backup or a sync of one file.
- After the update, the user pastes the OpenRouter key one time. An MCP app with OAuth asks for a
  new sign-in. An MCP app with a token has no field to type the token again, so the user removes
  that app and adds it again. The item "OpenRobin Safe Storage" stays in the macOS Keychain until
  the user deletes it.
- If `secret.key` is lost while secrets exist, the app logs it, makes a new key, and the user
  enters the secrets again. On a file system with no hard links, the app makes the key file
  directly, still with a check that never overwrites an existing key.

## Other options considered

- Keep `safeStorage` and sign each build with one fixed certificate, as OpenBot does. Rejected for
  now: it still prompts one time, and the project has no certificate in CI.
- A passphrase at each start. Rejected: the user must type it at each start.
- Keep `safeStorage` and add a key file only for Linux with no keyring. Rejected: macOS still
  prompts after each install.
