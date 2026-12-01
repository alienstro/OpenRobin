// OpenRobin browser extension (Manifest V3, Chromium and Firefox). It talks to the app through
// native messaging: the browser starts the host program, and the host talks to the app over a
// Unix socket. There is no open local port. The extension holds no logic about what is allowed:
// the app asks the user before each click, type and go. See docs/browser-extension.md.
const api = globalThis.browser ?? globalThis.chrome
const HOST = 'app.openrobin.host'
// Only Firefox has `browser.runtime.getBrowserInfo`. Newer Chromium also has a `browser` alias.
// A Chromium browser names itself in the brands list of the user agent. Brave and Edge do. When the
// list has no known name, the label is the neutral "Chromium browser" (not "chrome").
const brandNames = (globalThis.navigator?.userAgentData?.brands ?? []).map((b) => b.brand)
const pick = (name) => brandNames.some((b) => b === name)
const BROWSER =
  typeof globalThis.browser?.runtime?.getBrowserInfo === 'function'
    ? 'Firefox'
    : pick('Brave')
      ? 'Brave'
      : pick('Microsoft Edge')
        ? 'Edge'
        : pick('Google Chrome')
          ? 'Chrome'
          : 'Chromium browser'
const SETTLE_MS = 700
const LOAD_WAIT_MS = 15000

let port = null
let status = 'disconnected'
let lastError = ''
/** Waiting for the answer of the app to a pairing code. */
let pairing = null
/** What the last hello carried: 'token' or 'pair'. */
let lastHello = 'token'

/** Read the page: the visible text and a numbered list of the elements that the user can use. */
function readPage() {
  const SECRET =
    /pass(word|code|phrase)?\b|\bpin\b|\bcvv\b|\bcvc\b|secret|one[- ]time|\botp\b|cc-(number|csc|exp)|card.?number|\bssn\b/i
  const MAX_ELEMENTS = 80

  // The same cleaning as oneLine() in src/shared/mcp.ts. The app compares labels, so both sides must
  // give the same text for "< Back" or a label with an invisible character.
  const labelOf = (el) => {
    const text = (s) =>
      (s || '')
        .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\s]+/gu, ' ')
        .trim()
        .replace(/</g, '‹')
        .slice(0, 80)
        // The cut can end after a space. The app trims too, so both sides must trim last (S10).
        .trim()
    const aria = el.getAttribute('aria-label')
    if (aria) return text(aria)
    if (el.labels && el.labels.length) return text(el.labels[0].innerText)
    const by = el.getAttribute('aria-labelledby')
    if (by) {
      const t = by
        .split(/\s+/)
        .map((id) => document.getElementById(id)?.innerText || '')
        .join(' ')
      if (text(t)) return text(t)
    }
    if (el.placeholder) return text(el.placeholder)
    if (el.tagName === 'INPUT' && /^(button|submit|reset)$/i.test(el.type)) return text(el.value)
    return text(el.innerText || el.alt || el.title || el.name || el.id)
  }
  const sensitiveOf = (el) => {
    const ac = (el.getAttribute('autocomplete') || '').toLowerCase()
    return (
      (el.type || '').toLowerCase() === 'password' ||
      SECRET.test(labelOf(el)) ||
      SECRET.test(el.name || '') ||
      SECRET.test(el.id || '') ||
      /(password|one-time-code|cc-)/.test(ac)
    )
  }
  const roleOf = (el) => {
    const tag = el.tagName
    const type = (el.type || '').toLowerCase()
    const role = el.getAttribute('role')
    if (tag === 'A' || role === 'link') return 'link'
    if (tag === 'BUTTON' || role === 'button') return 'button'
    if (tag === 'SELECT') return 'select'
    if (tag === 'INPUT') {
      if (/^(button|submit|reset|image)$/.test(type)) return 'button'
      if (/^(checkbox|radio)$/.test(type)) return 'checkbox'
      return 'field'
    }
    if (tag === 'TEXTAREA' || el.isContentEditable) return 'field'
    return role === 'checkbox' ? 'checkbox' : 'other'
  }
  const visible = (el) => {
    const r = el.getBoundingClientRect()
    if (r.width === 0 || r.height === 0) return false
    const s = getComputedStyle(el)
    return s.visibility !== 'hidden' && s.display !== 'none'
  }

  globalThis.__orLabel = labelOf
  globalThis.__orSensitive = sensitiveOf
  globalThis.__orRole = roleOf
  const refs = (globalThis.__orRefs = new Map())

  const found = [
    ...document.querySelectorAll(
      'a[href], button, input:not([type=hidden]), select, textarea, [role=button], [role=link], [role=checkbox], [contenteditable=""], [contenteditable=true]'
    )
  ].filter(visible)
  const inView = (el) => {
    const r = el.getBoundingClientRect()
    return r.bottom > 0 && r.top < innerHeight
  }
  const ordered = [...found.filter(inView), ...found.filter((e) => !inView(e))].slice(
    0,
    MAX_ELEMENTS
  )
  const elements = ordered.map((el, i) => {
    const ref = i + 1
    refs.set(ref, el)
    const sensitive = sensitiveOf(el)
    const role = roleOf(el)
    let value = ''
    if (!sensitive) {
      if (role === 'field' && 'value' in el) value = el.value
      else if (role === 'select') value = el.selectedOptions[0]?.text || ''
      else if (role === 'checkbox') value = el.checked ? 'checked' : 'unchecked'
    }
    return {
      ref,
      role,
      label: labelOf(el),
      type: (el.type || el.tagName).toLowerCase(),
      value: value.slice(0, 100),
      sensitive,
      autocomplete: el.getAttribute('autocomplete') || ''
    }
  })
  return {
    url: location.href,
    title: document.title,
    text: (document.body?.innerText || '').slice(0, 6000),
    elements
  }
}

/**
 * Click or type, on the element of the last read. It checks that the element and the page are
 * still the ones that the user saw in the app. It never fills a secret field.
 */
function actOnPage(kind, ref, text, expect) {
  const el = globalThis.__orRefs?.get(ref)
  if (!el || !el.isConnected || !globalThis.__orLabel) {
    return { error: 'The element is gone. Read the page again.' }
  }
  if (location.href !== expect.url) return { error: 'The page changed. Read the page again.' }
  if (globalThis.__orLabel(el) !== expect.label) {
    return { error: 'The element changed. Read the page again.' }
  }
  if (kind === 'click') {
    el.scrollIntoView({ block: 'center' })
    el.click()
    return { ok: true }
  }
  // Never a password, a card number, a code or a secret. The app checks too, and so does this page code.
  if (globalThis.__orSensitive(el)) {
    return { error: 'This is a secret field. The agent never types there.' }
  }
  const type = (el.type || '').toLowerCase()
  if (/^(file|checkbox|radio|submit|button|reset|image|hidden)$/.test(type)) {
    return { error: 'You cannot type into this element.' }
  }
  el.focus()
  if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
    const proto =
      el.tagName === 'INPUT' ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, text)
    el.dispatchEvent(new Event('input', { bubbles: true }))
    el.dispatchEvent(new Event('change', { bubbles: true }))
    return { ok: true }
  }
  if (el.isContentEditable) {
    // A focus handler of the page can move the focus. The text must go only to the approved
    // element (review N6).
    if (document.activeElement !== el || globalThis.__orSensitive(document.activeElement)) {
      return { error: 'The page moved the focus. Read the page again.' }
    }
    document.execCommand('selectAll')
    document.execCommand('insertText', false, text)
    return { ok: true }
  }
  return { error: 'You cannot type into this element.' }
}

async function activeTab() {
  const [tab] = await api.tabs.query({ active: true, lastFocusedWindow: true })
  if (!tab || !tab.id || !/^https?:/.test(tab.url || '')) {
    throw new Error('The active tab is not an http or https page.')
  }
  const origin = new URL(tab.url).origin + '/*'
  if (!(await api.permissions.contains({ origins: [origin] }))) {
    throw new Error(
      'Allow OpenRobin to use pages: open the OpenRobin popup and press Pair or Allow.'
    )
  }
  return tab
}

async function run(tabId, func, args) {
  const [res] = await api.scripting.executeScript({ target: { tabId }, func, args })
  const out = res?.result
  if (!out) throw new Error('The page gave no answer.')
  if (out.error) throw new Error(out.error)
  return out
}

async function summary(tabId) {
  const tab = await api.tabs.get(tabId)
  return { url: tab.url, title: tab.title }
}

function waitForLoad(tabId) {
  return new Promise((resolve) => {
    const done = () => {
      api.tabs.onUpdated.removeListener(onUpdated)
      clearTimeout(timer)
      resolve()
    }
    const onUpdated = (id, info) => id === tabId && info.status === 'complete' && done()
    const timer = setTimeout(done, LOAD_WAIT_MS)
    api.tabs.onUpdated.addListener(onUpdated)
  })
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function handle(msg) {
  const tab = await activeTab()
  switch (msg.cmd) {
    case 'read':
      return run(tab.id, readPage, [])
    case 'click':
    case 'type': {
      await run(tab.id, actOnPage, [msg.cmd, msg.ref, msg.text ?? '', msg.expect])
      // The page may load a new address after a click.
      await sleep(SETTLE_MS)
      return summary(tab.id)
    }
    case 'go': {
      if (!/^https?:\/\//.test(msg.url)) throw new Error('Only http and https addresses.')
      // The user may have changed tabs after the approval. Do not replace another page (N4).
      if (msg.expectUrl && tab.url !== msg.expectUrl) {
        throw new Error('The active tab changed. Read the page again.')
      }
      const loaded = waitForLoad(tab.id)
      await api.tabs.update(tab.id, { url: msg.url })
      await loaded
      return summary(tab.id)
    }
    default:
      throw new Error('Unknown command.')
  }
}

async function onMessage(msg) {
  if (!msg || typeof msg !== 'object') return
  if (msg.t === 'welcome') {
    status = 'connected'
    lastError = ''
    if (msg.token) await api.storage.local.set({ token: msg.token })
    pairing?.resolve()
    pairing = null
  } else if (msg.t === 'denied') {
    status = 'denied'
    lastError = String(msg.reason || 'Not paired.')
    // A wrong code must not remove a token that works. Only a token hello can lose it (S11).
    if (lastHello === 'token') await api.storage.local.remove('token')
    pairing?.reject(new Error(lastError))
    pairing = null
  } else if (msg.t === 'cmd' && typeof msg.id === 'number') {
    try {
      const data = await handle(msg)
      port?.postMessage({ t: 'result', id: msg.id, ok: true, data })
    } catch (e) {
      port?.postMessage({ t: 'result', id: msg.id, ok: false, error: String(e?.message || e) })
    }
  }
}

async function connect(pair) {
  const { token } = await api.storage.local.get('token')
  if (!token && !pair) return
  // The host drops its socket on each hello. So send hello for a new port or a pairing only, never
  // on a timer: a command in progress would fail.
  let fresh = false
  if (!port) {
    try {
      port = api.runtime.connectNative(HOST)
    } catch (e) {
      lastError = String(e?.message || e)
      return
    }
    fresh = true
    port.onMessage.addListener(onMessage)
    port.onDisconnect.addListener(() => {
      lastError = port && api.runtime.lastError ? api.runtime.lastError.message : lastError
      port = null
      if (status !== 'denied') status = 'disconnected'
      // A pairing cannot finish without the link: tell the popup why.
      pairing?.reject(new Error(lastError || 'The link to OpenRobin closed.'))
      pairing = null
    })
    status = 'connecting'
  }
  if (fresh || pair) {
    lastHello = pair ? 'pair' : 'token'
    port.postMessage({ t: 'hello', browser: BROWSER, ...(pair ? { pair } : { token }) })
  }
}

api.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg?.t === 'status') {
    api.storage.local
      .get('token')
      .then(({ token }) => reply({ status, error: lastError, paired: !!token }))
    return true
  }
  if (msg?.t === 'pair') {
    pairing?.reject(new Error('A new code replaced this one.'))
    const wait = new Promise((resolve, reject) => (pairing = { resolve, reject }))
    connect(String(msg.code))
      .then(() => wait)
      .then(
        () => reply({ ok: true }),
        (e) => reply({ ok: false, error: String(e?.message || e) })
      )
    return true
  }
  if (msg?.t === 'unpair') {
    api.storage.local.remove('token').then(() => {
      port?.disconnect()
      port = null
      status = 'disconnected'
      reply({ ok: true })
    })
    return true
  }
  return false
})

// The user focuses another browser window: tell the app, so it uses this browser.
api.windows?.onFocusChanged.addListener(
  (id) => id !== api.windows.WINDOW_ID_NONE && port?.postMessage({ t: 'focus' })
)

api.alarms.create('reconnect', { periodInMinutes: 1 })
api.alarms.onAlarm.addListener(() => connect())
api.runtime.onStartup.addListener(() => connect())
api.runtime.onInstalled.addListener(() => connect())
connect()
