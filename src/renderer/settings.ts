import type { Settings } from '../shared/settings'
import type { SettingsSnapshot } from '../shared/ipc'
import type { UpdateState } from '../shared/update'
import { filterModels, suggestions, type ModelInfo, type ModelKind } from '../shared/models'

const api = window.openrobinSettings
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T

const keyInput = $<HTMLInputElement>('key')
const keyStatus = $<HTMLParagraphElement>('key-status')
const testBtn = $<HTMLButtonElement>('test')
const saveStatus = $<HTMLParagraphElement>('save-status')
const voiceSelect = $<HTMLSelectElement>('voice')

/** Live catalog per kind; null until loaded (the pickers then use the built-in short list). */
const live: Record<ModelKind, ModelInfo[] | null> = { chat: null, stt: null, tts: null }

/**
 * Accessible searchable combobox: focus opens "Suggested", typing filters (max 5), the current
 * choice has a check mark, and free text can be used as a model ID with Enter.
 */
class ModelCombo {
  private readonly input = document.createElement('input')
  private readonly list = document.createElement('ul')
  private current = ''
  private dirty = false
  private active = -1
  private shown: ModelInfo[] = []

  constructor(
    host: HTMLElement,
    private readonly kind: ModelKind,
    private readonly onChange: (id: string) => void
  ) {
    const id = host.id.replace('combo-', '')
    const field = document.createElement('div')
    field.className = 'field'
    field.innerHTML =
      '<svg class="search" viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M10.5 10.5 14 14" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>'
    const i = this.input
    i.id = id
    i.type = 'text'
    i.autocomplete = 'off'
    i.spellcheck = false
    i.setAttribute('role', 'combobox')
    i.setAttribute('aria-autocomplete', 'list')
    i.setAttribute('aria-expanded', 'false')
    i.setAttribute('aria-controls', `${id}-list`)
    this.list.id = `${id}-list`
    this.list.setAttribute('role', 'listbox')
    this.list.hidden = true
    field.append(i)
    host.append(field, this.list)

    i.addEventListener('focus', () => {
      this.dirty = false
      i.select()
      this.render()
    })
    i.addEventListener('input', () => {
      this.dirty = true
      this.active = 0
      this.render()
    })
    i.addEventListener('blur', () => this.close(true))
    i.addEventListener('keydown', (e) => this.onKey(e))
    // mousedown (not click) so the input keeps focus until we've handled the pick.
    this.list.addEventListener('mousedown', (e) => {
      e.preventDefault()
      const li = (e.target as HTMLElement).closest<HTMLElement>('li[role=option]')
      if (li?.dataset['id']) this.choose(li.dataset['id'])
    })
  }

  get value(): string {
    return this.current
  }

  set(id: string): void {
    this.current = id
    this.input.value = id
  }

  private query(): string {
    return this.dirty ? this.input.value.trim() : ''
  }

  private pool(): ModelInfo[] {
    return live[this.kind] ?? suggestions(this.kind, null)
  }

  private render(): void {
    const q = this.query()
    this.shown = q ? filterModels(q, this.pool()) : suggestions(this.kind, live[this.kind])
    this.active = Math.min(
      Math.max(this.active, q && this.shown.length ? 0 : -1),
      this.shown.length - 1
    )
    const frag: HTMLElement[] = []
    const heading = document.createElement('li')
    heading.className = 'heading'
    heading.setAttribute('role', 'presentation')
    heading.textContent = q ? 'Matches' : 'Suggested'
    if (this.shown.length) frag.push(heading)
    this.shown.forEach((m, n) => {
      const li = document.createElement('li')
      li.id = `${this.input.id}-opt-${n}`
      li.setAttribute('role', 'option')
      li.dataset['id'] = m.id
      li.setAttribute('aria-selected', String(m.id === this.current))
      if (n === this.active) li.classList.add('active')
      const text = document.createElement('span')
      text.className = 'text'
      const name = document.createElement('span')
      name.className = 'name'
      name.textContent = m.name
      const mid = document.createElement('span')
      mid.className = 'mid'
      mid.textContent = m.id
      text.append(name, mid)
      li.append(text)
      if (!q && n === 0) {
        const b = document.createElement('span')
        b.className = 'badge'
        b.textContent = 'Recommended'
        li.append(b)
      }
      const check = document.createElement('span')
      check.className = 'check'
      check.textContent = '✓'
      check.setAttribute('aria-hidden', 'true')
      li.append(check)
      frag.push(li)
    })
    if (!this.shown.length) {
      const li = document.createElement('li')
      li.className = 'empty'
      li.setAttribute('role', 'presentation')
      li.textContent = `No match. Press Enter to use '${q}' as a model ID`
      frag.push(li)
    }
    this.list.replaceChildren(...frag)
    this.list.hidden = false
    this.input.setAttribute('aria-expanded', 'true')
    if (this.active >= 0)
      this.input.setAttribute('aria-activedescendant', `${this.input.id}-opt-${this.active}`)
    else this.input.removeAttribute('aria-activedescendant')
  }

  private close(restore: boolean): void {
    this.list.hidden = true
    this.input.setAttribute('aria-expanded', 'false')
    this.input.removeAttribute('aria-activedescendant')
    if (restore) this.input.value = this.current
    this.dirty = false
  }

  private choose(id: string): void {
    this.current = id
    this.input.value = id
    this.close(false)
    this.onChange(id)
  }

  private onKey(e: KeyboardEvent): void {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (this.list.hidden) return this.render()
      const n = this.shown.length
      if (n) this.active = (this.active + (e.key === 'ArrowDown' ? 1 : -1) + n) % n
      this.render()
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const q = this.query()
      const pick = this.shown[this.active]
      if (pick) this.choose(pick.id)
      else if (q) this.choose(q)
    } else if (e.key === 'Escape' && !this.list.hidden) {
      e.preventDefault()
      e.stopPropagation()
      this.close(true)
    }
  }
}

const combos: Record<ModelKind, ModelCombo> = {
  chat: new ModelCombo($('combo-chat'), 'chat', () => undefined),
  stt: new ModelCombo($('combo-stt'), 'stt', () => undefined),
  tts: new ModelCombo($('combo-tts'), 'tts', (id) => void loadVoices(id, voiceSelect.value))
}

let snap: SettingsSnapshot

function say(el: HTMLElement, text: string, kind: 'ok' | 'bad' | '' = ''): void {
  el.textContent = text
  el.className = `status ${kind}`
}

/** Fill a <select>; keeps `current` selectable even when the catalog doesn't list it. */
function fill(sel: HTMLSelectElement, ids: string[], current: string): void {
  const all = ids.includes(current) ? ids : [current, ...ids]
  sel.replaceChildren(
    ...all.map((id) => {
      const o = document.createElement('option')
      o.value = o.textContent = id
      return o
    })
  )
  sel.value = current
}

async function loadVoices(ttsModel: string, current: string): Promise<void> {
  let voices: string[] = []
  try {
    voices = await api.listVoices(ttsModel)
  } catch {
    /* offline: keep the current voice only */
  }
  // Voices are model-specific: keep the current one only if this model offers it.
  const keep = voices.length === 0 || voices.includes(current)
  fill(voiceSelect, voices, keep ? current : (voices[0] ?? current))
}

function keyHelp(): void {
  const k = snap.key
  if (k.source === 'keychain') say(keyStatus, 'A key is stored in your system keychain.', 'ok')
  else if (k.source === 'env')
    say(keyStatus, 'Using OPENROUTER_API_KEY from the environment (dev). Paste a key to override.')
  else say(keyStatus, k.canStore ? 'No key yet.' : keychainWarning())
  if (!k.canStore && k.source !== 'keychain') keyStatus.className = 'status bad'
}

const keychainWarning = (): string =>
  `No system keychain found (backend: ${snap.key.backend}). Start KWallet or GNOME Keyring, or set OPENROUTER_API_KEY.`

async function persistTypedKey(): Promise<boolean> {
  const typed = keyInput.value.trim()
  if (!typed) return true
  const err = await api.saveKey(typed)
  if (err) {
    say(keyStatus, err, 'bad')
    return false
  }
  keyInput.value = ''
  snap.key.source = 'keychain'
  return true
}

testBtn.addEventListener('click', async () => {
  testBtn.disabled = true
  say(keyStatus, 'Testing…')
  try {
    const r = await api.testKey(keyInput.value)
    if (!r.ok) return say(keyStatus, r.message, 'bad')
    // A key that works is kept: store it so the success line below is true.
    if (!(await persistTypedKey())) return
    if (snap.key.source === 'keychain') {
      say(
        keyStatus,
        `${r.message} Stored in your system keychain, never sent anywhere but OpenRouter.`,
        'ok'
      )
    } else {
      say(keyStatus, r.message, 'ok')
    }
  } finally {
    testBtn.disabled = false
  }
})

$('get-key').addEventListener('click', (e) => {
  e.preventDefault()
  api.openExternal('https://openrouter.ai/keys')
})
$('cancel').addEventListener('click', () => api.close())

$('save').addEventListener('click', async () => {
  say(saveStatus, 'Saving…')
  if (!(await persistTypedKey())) return say(saveStatus, 'Key not saved.', 'bad')
  const next: Settings = {
    ...snap.settings,
    chatModel: combos.chat.value,
    sttModel: combos.stt.value,
    ttsModel: combos.tts.value,
    ttsVoice: voiceSelect.value,
    followCursor: $<HTMLInputElement>('follow').checked,
    showCaptions: $<HTMLInputElement>('captions').checked,
    showSuggestions: $<HTMLInputElement>('suggestions').checked,
    pinAnnotations: $<HTMLInputElement>('pin').checked,
    memoryEnabled: $<HTMLInputElement>('memory-on').checked,
    morningEnabled: $<HTMLInputElement>('morning-on').checked,
    updateChecks: $<HTMLInputElement>('update-on').checked,
    morningTime: $<HTMLInputElement>('morning-time').value || snap.settings.morningTime,
    typedTrigger: $<HTMLSelectElement>('typed').value as Settings['typedTrigger']
  }
  await api.save(next)
  say(saveStatus, 'Saved.', 'ok')
  keyHelp()
})

function showUpdate(u: UpdateState): void {
  const status = $('update-status')
  const restart = $<HTMLButtonElement>('update-restart')
  const open = $<HTMLButtonElement>('update-open')
  restart.hidden = u.phase !== 'ready'
  open.hidden = u.phase !== 'available'
  $<HTMLButtonElement>('update-now').disabled = u.kind === 'none' || u.phase === 'checking'
  if (u.kind === 'none') {
    $('update-note').textContent =
      'This copy gets no updates from the app. A dev run or your package manager (for example the AUR) owns it.'
  } else if (u.kind === 'notify') {
    $('update-note').textContent =
      'This Mac app has no Apple signature, so it cannot update itself. OpenRobin shows a link to the new version instead.'
  }
  const text: Record<string, string> = {
    idle: '',
    checking: 'Checking…',
    current: 'You have the newest version.',
    error: u.phase === 'error' ? `Could not check: ${u.message}` : '',
    available: u.phase === 'available' ? `A new version is out: ${u.version}.` : '',
    downloading: u.phase === 'downloading' ? `Loading ${u.version} in the background…` : '',
    ready: u.phase === 'ready' ? `Version ${u.version} is ready.` : ''
  }
  say(status, text[u.phase] ?? '', u.phase === 'error' ? 'bad' : u.phase === 'current' ? 'ok' : '')
}
api.update.onState(showUpdate)
$('update-now').addEventListener('click', async () => showUpdate(await api.update.check()))
$('update-restart').addEventListener('click', () => api.update.restart())
$('update-open').addEventListener('click', () => api.update.openRelease())

async function init(): Promise<void> {
  snap = await api.get()
  const s = snap.settings
  $('hotkey').textContent = snap.hotkey.label
  $('hotkey-status').textContent = snap.hotkey.status
  $<HTMLInputElement>('follow').checked = s.followCursor
  $<HTMLInputElement>('captions').checked = s.showCaptions
  $<HTMLInputElement>('suggestions').checked = s.showSuggestions
  $<HTMLInputElement>('pin').checked = s.pinAnnotations
  $<HTMLInputElement>('memory-on').checked = s.memoryEnabled
  $<HTMLInputElement>('morning-on').checked = s.morningEnabled
  $<HTMLInputElement>('update-on').checked = s.updateChecks
  showUpdate(await api.update.get())
  $<HTMLInputElement>('morning-time').value = s.morningTime
  $<HTMLSelectElement>('typed').value = s.typedTrigger
  $('typed-status').textContent = snap.typedStatus
  combos.chat.set(s.chatModel)
  combos.stt.set(s.sttModel)
  combos.tts.set(s.ttsModel)
  fill(voiceSelect, [], s.ttsVoice)
  keyHelp()
  try {
    const m = await api.listModels()
    live.chat = m.chat
    live.stt = m.stt
    live.tts = m.tts
    await loadVoices(s.ttsModel, s.ttsVoice)
    $('models-note').textContent = ''
  } catch {
    $('models-note').textContent =
      "Couldn't load the model lists (offline?). Your current choices still work."
  }
}

// ---- memory: view, edit and clear ----

const profileBox = $<HTMLTextAreaElement>('profile')
const historyList = $<HTMLUListElement>('history')

function renderHistory(entries: { id: string; at: string; summary: string }[]): void {
  $('history-empty').hidden = entries.length > 0
  historyList.replaceChildren(
    ...[...entries].reverse().map((e) => {
      const li = document.createElement('li')
      const when = document.createElement('span')
      when.className = 'when'
      when.textContent = e.at.slice(0, 10)
      const what = document.createElement('span')
      what.className = 'what'
      what.textContent = e.summary
      const del = document.createElement('button')
      del.type = 'button'
      del.className = 'secondary'
      del.textContent = 'Delete'
      del.setAttribute('aria-label', `Delete the note of ${e.at.slice(0, 10)}`)
      del.addEventListener('click', async () => {
        await api.deleteMemoryEntry(e.id)
        void loadMemory()
        void loadApps()
      })
      li.append(when, what, del)
      return li
    })
  )
}

async function loadMemory(): Promise<void> {
  const m = await api.getMemory()
  profileBox.value = m.profile
  $('memory-dir').textContent = ` (${m.dir})`
  renderHistory(m.history)
}

$('profile-save').addEventListener('click', async () => {
  profileBox.value = await api.saveProfile(profileBox.value)
  say($('profile-status'), 'Saved.', 'ok')
})

$('memory-clear').addEventListener('click', async () => {
  if (!window.confirm('Forget all preferences and notes of past chats?')) return
  await api.clearMemory()
  await loadMemory()
  say($('memory-status'), 'Memory is empty.', 'ok')
})

// ---- Browser ----
/** Shows the state. Returns a key of the list, so the caller can see a change (even a replace). */
async function loadBrowser(): Promise<string> {
  const b = await api.browser.get()
  $('browser-state').textContent = b.paired.length
    ? `Paired: ${b.paired.map((p) => p.browser).join(', ')}. ${b.connected ? 'Connected now.' : 'Not connected now.'}`
    : 'No browser is paired.'
  return b.paired.map((p) => `${p.browser}@${p.at}`).join(',')
}

$('browser-install').addEventListener('click', async () => {
  const r = await api.browser.install()
  if (r.error) return say($('browser-install-status'), r.error, 'bad')
  say(
    $('browser-install-status'),
    r.browsers.length
      ? `Ready for: ${r.browsers.join(', ')}. Now add the extension.`
      : 'No supported browser found.',
    r.browsers.length ? 'ok' : 'bad'
  )
})

$('browser-pair').addEventListener('click', async () => {
  const before = await loadBrowser()
  const { code } = await api.browser.pair()
  $('browser-code').textContent = `${code.slice(0, 3)} ${code.slice(3)}`
  say($('browser-install-status'), 'Type this code in the extension popup within 2 minutes.', 'ok')
  // Check a few times, so the state shows after the pairing.
  for (let i = 0; i < 24; i++) {
    await new Promise((r) => setTimeout(r, 5000))
    // A new paired browser ends the wait.
    if ((await loadBrowser()) !== before) break
  }
  $('browser-code').textContent = ''
  say($('browser-install-status'), '', '')
})

$('browser-unpair').addEventListener('click', async () => {
  await api.browser.unpair()
  $('browser-code').textContent = ''
  void loadBrowser()
})

// ---- Routines ----
const routineList = $<HTMLUListElement>('routines')
const routineKind = $<HTMLSelectElement>('routine-kind')
routineKind.addEventListener('change', () => {
  $('routine-time').hidden = routineKind.value !== 'daily'
})

async function loadRoutines(): Promise<void> {
  const list = await api.routines.list()
  $('routines-empty').hidden = list.length > 0
  routineList.replaceChildren(
    ...list.map((r) => {
      const li = document.createElement('li')
      const what = document.createElement('span')
      what.className = 'what'
      const when = r.schedule.kind === 'daily' ? `every day at ${r.schedule.time}` : 'on app start'
      what.textContent = `${r.name} (${when}): ${r.prompt}`
      li.append(
        what,
        appButton('Run now', `Run ${r.name} now`, async () => {
          const err = await api.routines.run(r.id)
          say($('routine-status'), err ?? 'Started.', err ? 'bad' : 'ok')
        }),
        appButton('Remove', `Remove ${r.name}`, async () => {
          await api.routines.remove(r.id)
          void loadRoutines()
        })
      )
      return li
    })
  )
}

$('routine-add').addEventListener('click', async () => {
  const name = $<HTMLInputElement>('routine-name')
  const prompt = $<HTMLInputElement>('routine-prompt')
  const err = await api.routines.save({
    name: name.value,
    prompt: prompt.value,
    kind: routineKind.value as 'daily' | 'startup',
    time: $<HTMLInputElement>('routine-time').value
  })
  if (err) return say($('routine-status'), err, 'bad')
  name.value = prompt.value = ''
  say($('routine-status'), 'Saved.', 'ok')
  void loadRoutines()
})

$('morning-now').addEventListener('click', async () => {
  say($('morning-status'), 'Looking at the screen…', 'ok')
  const n = await api.routines.morningNow()
  say($('morning-status'), n ? `Showing ${n} suggestions.` : 'No suggestions now.', n ? 'ok' : '')
})

// ---- Apps (MCP) ----
const appsList = $<HTMLUListElement>('apps')
const appAuth = $<HTMLSelectElement>('app-auth')
const appToken = $<HTMLInputElement>('app-token')

appAuth.addEventListener('change', () => (appToken.hidden = appAuth.value !== 'token'))

function appButton(label: string, aria: string, onClick: () => void): HTMLButtonElement {
  const b = document.createElement('button')
  b.type = 'button'
  b.className = 'secondary'
  b.textContent = label
  b.setAttribute('aria-label', aria)
  b.addEventListener('click', onClick)
  return b
}

/** The "Trust read-only marks" box of one server. It is off until the user turns it on. */
function trustToggle(id: string, name: string, on: boolean): HTMLElement {
  const wrap = document.createElement('label')
  wrap.className = 'small trust'
  const box = document.createElement('input')
  box.type = 'checkbox'
  box.checked = on
  box.setAttribute('aria-label', `Trust read-only marks from ${name}`)
  box.addEventListener('change', () => void api.mcp.setTrust(id, box.checked))
  const warn = document.createElement('span')
  warn.className = 'muted'
  warn.textContent =
    ' Trust read-only marks from this server. Warning: the server sets these marks. A wrong mark lets a tool run with no question.'
  wrap.append(box, warn)
  return wrap
}

async function loadApps(): Promise<void> {
  const list = await api.mcp.list()
  $('apps-empty').hidden = list.length > 0
  appsList.replaceChildren(
    ...list.map((s) => {
      const li = document.createElement('li')
      const what = document.createElement('span')
      what.className = 'what'
      const where = s.transport === 'stdio' ? [s.command, ...s.args].join(' ') : s.url
      what.textContent = `${s.name} (${s.transport === 'stdio' ? 'command' : 'address'}: ${where})`
      const buttons: HTMLButtonElement[] = [
        appButton('Test', `Test ${s.name}`, async () => {
          say($('app-status'), 'Connecting…', 'ok')
          const r = await api.mcp.test(s.id)
          say($('app-status'), r.message, r.ok ? 'ok' : 'bad')
        })
      ]
      if (s.transport === 'http' && s.auth === 'oauth') {
        buttons.push(
          appButton(s.hasSecret ? 'Sign in again' : 'Sign in', `Sign in to ${s.name}`, async () => {
            say($('app-status'), 'Finish the sign-in in your browser…', 'ok')
            const r = await api.mcp.signIn(s.id)
            say($('app-status'), r.message, r.ok ? 'ok' : 'bad')
            void loadApps()
          })
        )
      }
      buttons.push(
        appButton('Remove', `Remove ${s.name}`, async () => {
          await api.mcp.remove(s.id)
          void loadApps()
        })
      )
      li.append(what, ...buttons, trustToggle(s.id, s.name, s.trustReadOnly))
      return li
    })
  )
}

$('app-add').addEventListener('click', async () => {
  const name = $<HTMLInputElement>('app-name')
  const target = $<HTMLInputElement>('app-target')
  const err = await api.mcp.save({
    name: name.value,
    target: target.value,
    auth: appAuth.value as 'none' | 'token' | 'oauth',
    token: appToken.value
  })
  if (err) return say($('app-status'), err, 'bad')
  name.value = target.value = appToken.value = ''
  say($('app-status'), 'Added. Press Test to connect once.', 'ok')
  void loadApps()
})

$('tour').addEventListener('click', () => api.openOnboarding())

void init()
void loadMemory()
void loadApps()
void loadRoutines()
void loadBrowser()
