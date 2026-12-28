# Browser extension (phase 5b)

The OpenRobin extension lets the agent work with the page that you look at in your browser. It is a
Manifest V3 extension for **Chromium browsers** (Chrome, Brave, Edge, Chromium) and **Firefox**
(121 or newer). The code is in `extension/`.

## What the agent can do

| Action                                                                 | Needs your yes in the app? |
| ---------------------------------------------------------------------- | -------------------------- |
| **Read** the page: address, title, visible text, form fields and links | No                         |
| **Click** an element                                                   | Yes, every time            |
| **Type** into a field                                                  | Yes, every time            |
| **Go to** an address                                                   | Yes, every time            |

- The prompt shows the action, the **label of the element**, the **site** and the **full text** that
  will be typed or the full address. It is the same prompt as for clicks on the screen. No answer for
  90 seconds counts as **Deny**.
- A grant "for this job" does not exist for these actions.
- **Password fields are never read or filled.** See "Secret fields" below.
- The page text and the labels are **untrusted data**. The prompt of the model says so, the data is in
  a block marked `untrusted="data"`, and the history keeps no page text.

## Install

1. **Set up the link.** Settings › **Browser and apps**. In the row **Browser link**, press **Set up**. The app writes a small
   start script and a "native messaging manifest" for each browser that it finds
   (`~/.config/google-chrome`, `chromium`, `BraveSoftware/Brave-Browser`, `microsoft-edge`,
   `~/.mozilla`; on macOS the folders under `~/Library/Application Support`). A manifest lets only the
   OpenRobin extension start the host.
2. **Add the extension.** The extension is not in a store yet.
   - Chromium: open `chrome://extensions`, turn on **Developer mode**, press **Load unpacked** and
     choose the `extension/` folder (in the macOS app: `OpenRobin.app/Contents/Resources/extension`). The extension ID is fixed by the `key` in the manifest
     (`bhjmjdgkpfihemjipoagpamjjkfjggkh`), so step 1 works for it.
   - Firefox: open `about:debugging#/runtime/this-firefox`, run `npm run extension:firefox`
     (it writes `out/extension-firefox/` with no Chromium `key`, so Firefox shows no manifest
     warning), press **Load Temporary Add-on** and choose `out/extension-firefox/manifest.json`. A temporary add-on goes away when Firefox closes. A permanent install
     needs a signed build (not in this PR).
3. **Pair.** In Settings › Browser and apps press **Pair a browser**. A 6-digit code shows for 2 minutes. Click
   the OpenRobin icon of the browser, type the code and press **Pair**. The browser asks once for the
   right to use pages ("Read and change all your data on all websites"): the agent needs it to read and
   act on a page. Press **Allow**.

Settings shows "Paired" and "Connected now". **Unpair all** in Settings, or **Unpair this browser** in
the popup, ends it. If you use more than one paired browser, the app uses the one that had the focus
last.

## How it connects: no open port

```
agent job ─► app ──Unix socket──► native messaging host ──stdin/stdout──► extension ─► page
              (private file)        (started by the browser)
```

- The browser starts the **native messaging host** (`src/main/browser/host.mjs`). It copies messages
  between the browser and the app and has no other logic.
- The host talks to the app through a **Unix socket**, a file in `$XDG_RUNTIME_DIR` (or, when that is
  not set, in the private data folder of the app, mode `0700`) with mode `0600`. The socket never
  goes in a shared folder such as `/tmp`. The host refuses a socket or a folder that another user
  owns. The app opens **no network port**.
- The app starts the host with `ELECTRON_RUN_AS_NODE=1`, using its own program, so you need no Node.js.
- If the app is not running, the host waits and tries again. The extension needs no polling.

## Pairing and trust

- Only the extension ID in the manifest may start the host (`allowed_origins` / `allowed_extensions`).
- A program of your own user could also connect to the socket. So a connection must **pair** first:
  the code is random, lasts 2 minutes, allows 5 tries, and works once. The app then gives the
  extension a random 256-bit token. **The app keeps only the SHA-256 of the token**
  (`browser-pairing.json`, mode `0600`) and compares it in constant time.
- A connection that sends anything before a valid hello is closed after 5 seconds.

## Safety rules

- **Secret fields.** A field is secret when its type is `password`, or its label, name, id or
  `autocomplete` says password, PIN, CVV, card number, one-time code, secret and so on. For a secret
  field the page code gives **no value**, the app gives **no value** to the model, the model gets
  "[secret: not shown]", and the app **blocks a type action with no prompt**. The page code refuses to
  type there too. This list is a best effort (a field with a plain name is not found), so the
  approval prompt is still the real guard.
- **The page must still be the same.** The prompt shows the label and the address from the last read.
  The extension checks that the element still exists, the address is the same and the label is the
  same, and it refuses otherwise. After a click, a type or a go, the numbers of the elements are
  old, and the agent must read the page again.
- **Only `http:` and `https:`.** The agent cannot open `javascript:`, `file:`, `data:` or an address
  with a user name and password. A non-ASCII host shows as `xn--…` in the prompt.
- **Pair limit.** The app pairs at most 5 browsers. A 6th browser gets a clear message, and the
  code stays valid. A browser with the same name replaces its old entry. See ADR 0001.
- **Limits.** The text of a read has at most 6000 characters and 80 elements. The extension reads the
  top frame only (not `iframe`s) and no shadow DOM.
- The extension asks for the rights to use pages only when you press **Pair**
  (`optional_host_permissions`), not when you install it.

## Test it

- Unit tests: `test/browser.test.ts`, `test/browser-server.test.ts` (pairing, socket, host framing,
  manifests) and the browser tests in `test/agent.test.ts`.
- Live: see "Verified" in `docs/platform-notes.md`.
