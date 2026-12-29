import type { Settings } from '../shared/settings'
import { SMART_CATEGORIES } from '../shared/agent-direct'
import type { SettingsSnapshot } from '../shared/ipc'
import type { UpdateState } from '../shared/update'
import { LOCALES } from '../shared/locales'
import { pickVoice } from '../shared/voice-language'
import type { MessageKey } from '../shared/i18n'
import { applyI18n, onExternalLink, t, tn } from './i18n'
import { findSettings, markCurrent, showPage, type SettingRow } from './settings-menu'
import {
  CHORD_MESSAGES,
  ChordRecorder,
  chordLabel,
  chordProblem,
  resolveAsk,
  resolvePtt
} from '../shared/chord'

applyI18n()
import { filterModels, suggestions, type ModelInfo, type ModelKind } from '../shared/models'

const api = window.openrobinSettings
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T

const keyInput = $<HTMLInputElement>('key')
const keyStatus = $<HTMLParagraphElement>('key-status')
const testBtn = $<HTMLButtonElement>('test')
const saveStatus = $<HTMLParagraphElement>('save-status')
const voiceSelect = $<HTMLSelectElement>('voice')
// A model with no voice list takes a typed voice ID (see docs/adr/0009).
const voiceInput = $<HTMLInputElement>('voice-id')
let shownVoices: string[] = []
const voiceValue = (): string => (voiceSelect.hidden ? voiceInput.value.trim() : voiceSelect.value)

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
    // The chevron is a mouse aid only: Tab skips it, and the arrow keys open the list (issue 29).
    const chevron = document.createElement('button')
    chevron.type = 'button'
    chevron.className = 'chevron'
    chevron.tabIndex = -1
    chevron.setAttribute('aria-hidden', 'true')
    chevron.innerHTML =
      '<svg viewBox="0 0 16 16"><path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>'
    // A new focus opens "Suggested", as a click in the field does.
    chevron.addEventListener('mousedown', (e) => {
      e.preventDefault()
      i.blur()
      i.focus()
    })
    field.append(i, chevron)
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
    heading.textContent = t(q ? 'settings.matches' : 'settings.suggested')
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
        b.textContent = t('settings.recommended')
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
      li.textContent = t('settings.noMatch', { query: q })
      frag.push(li)
    }
    this.list.replaceChildren(...frag)
    this.list.hidden = false
    // The list of a low field, such as Voice, would end under the Save bar.
    this.list.scrollIntoView({ block: 'nearest' })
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
  tts: new ModelCombo($('combo-tts'), 'tts', (id) => void loadVoices(id, voiceValue()))
}

let snap: SettingsSnapshot

function say(el: HTMLElement, text: string, kind: 'ok' | 'bad' | '' = ''): void {
  el.textContent = text
  el.className = `status ${kind}`
}

/** The answer of an Add form. It is under the form, so it can be below the edge of the page. */
function sayAdded(el: HTMLElement, err: string | null, done: string): void {
  say(el, err || done, err ? 'bad' : 'ok')
  el.scrollIntoView({ block: 'nearest' })
}

async function loadVoices(ttsModel: string, current: string): Promise<void> {
  let voices: string[] | null = null
  try {
    voices = await api.listVoices(ttsModel)
  } catch {
    /* offline: keep the current voice */
  }
  const voice = pickVoice(voices, shownVoices, current)
  shownVoices = voices ?? []
  voiceSelect.replaceChildren(...shownVoices.map((id) => new Option(id, id)))
  voiceSelect.hidden = shownVoices.length === 0
  voiceInput.hidden = !voiceSelect.hidden
  voiceSelect.value = voiceInput.value = voice
}

const robinNote = document.querySelector('.menu .note') as HTMLElement
function showRobinNote(): void {
  robinNote.hidden = snap.key.source !== 'none'
}

function keyHelp(): void {
  const k = snap.key
  showRobinNote()
  if (k.source === 'stored') say(keyStatus, t('settings.keyInKeychain'), 'ok')
  else if (k.source === 'env') say(keyStatus, t('settings.keyFromEnv'))
  else say(keyStatus, k.canStore ? t('settings.noKey') : keychainWarning(), 'bad')
  if (!k.canStore && k.source !== 'stored') keyStatus.className = 'status bad'
}

const keychainWarning = (): string => t('settings.noKeychain', { backend: snap.key.backend })

async function persistTypedKey(): Promise<boolean> {
  const typed = keyInput.value.trim()
  if (!typed) return true
  const err = await api.saveKey(typed)
  if (err) {
    say(keyStatus, err, 'bad')
    return false
  }
  keyInput.value = ''
  snap.key.source = 'stored'
  showRobinNote()
  return true
}

testBtn.addEventListener('click', async () => {
  testBtn.disabled = true
  say(keyStatus, t('settings.testing'))
  try {
    const r = await api.testKey(keyInput.value)
    if (!r.ok) return say(keyStatus, r.message, 'bad')
    // A key that works is kept: store it so the success line below is true.
    if (!(await persistTypedKey())) return
    if (snap.key.source === 'stored') {
      say(keyStatus, t('settings.keyStored', { message: r.message }), 'ok')
    } else {
      say(keyStatus, r.message, 'ok')
    }
  } finally {
    testBtn.disabled = false
  }
})

onExternalLink((url) => api.openExternal(url))
const languageSelect = $<HTMLSelectElement>('language')
languageSelect.replaceChildren(
  new Option(t('settings.languageAuto'), 'auto'),
  ...Object.values(LOCALES).map((l) => new Option(l.nativeName, l.code))
)
const voiceNote = $('language-voice-note')
const showVoiceNote = (): void => {
  voiceNote.hidden = !LOCALES[languageSelect.value]?.voiceLimited
}
languageSelect.addEventListener('change', showVoiceNote)
// Each mode shows its own note (ADR 0021).
const modes = [...$('permission-mode').querySelectorAll('input')]
const modeValue = (): string => modes.find((m) => m.checked)?.value ?? 'ask'
function showMode(): void {
  $('ask-note').hidden = modeValue() !== 'ask'
  $('smart-box').hidden = modeValue() !== 'smart'
  $('always-warning').hidden = modeValue() !== 'always'
}
$('permission-mode').addEventListener('change', showMode)
function setMode(mode: string): void {
  // An unknown value leaves the choice as it is (ADR 0021).
  for (const m of modes) if (m.value === mode) m.checked = true
  showMode()
}
/** A user can take the marked mode for the active one, so say that Save is still necessary. */
function showUnsaved(): void {
  const s = snap.settings
  const saved =
    modeValue() === s.agentPermissionMode &&
    SMART_CATEGORIES.every((c) => $<HTMLInputElement>(`smart-${c}`).checked === s.agentSmart[c])
  say(saveStatus, saved ? '' : t('settings.modeNotSaved'), 'bad')
}
$('page-permissions').addEventListener('change', showUnsaved)

const MAC_PANES = ['microphone', 'screen', 'accessibility'] as const
async function loadMac(): Promise<void> {
  if ($('mac-section').hidden) return
  const now = await api.macPermissions()
  for (const pane of MAC_PANES) {
    const allowed = now[pane] === true || now[pane] === 'granted'
    const state = $(`mac-${pane}-state`)
    state.textContent = t(allowed ? 'settings.macAllowed' : 'settings.off')
    state.className = allowed ? 'ok' : 'warn'
    $(`mac-${pane}-open`).textContent = t(allowed ? 'settings.macOpen' : 'settings.macAllow')
  }
}
for (const pane of MAC_PANES) {
  $(`mac-${pane}-open`).addEventListener('click', async () => {
    await api.requestMacPermission(pane)
    void loadMac()
  })
}
// The user changes these states in System Settings, so read them again on the way back.
window.addEventListener('focus', () => void loadMac())
$('open-apps').addEventListener('click', () => goTo('apps'))
$('cancel').addEventListener('click', () => api.close())

$('save').addEventListener('click', async () => {
  say(saveStatus, t('settings.saving'))
  if (!(await persistTypedKey())) {
    // Only Key and models shows the reason.
    goTo('models')
    return say(saveStatus, t('settings.keyNotSaved'), 'bad')
  }
  const next: Settings = {
    ...snap.settings,
    chatModel: combos.chat.value,
    sttModel: combos.stt.value,
    ttsModel: combos.tts.value,
    ttsVoice: voiceValue(),
    cuaDriver: $<HTMLInputElement>('cua-driver').checked,
    wakeWord: $<HTMLInputElement>('wake-word').checked,
    followCursor: $<HTMLInputElement>('follow').checked,
    showCaptions: $<HTMLInputElement>('captions').checked,
    showShortcutHint: $<HTMLInputElement>('shortcut-hint').checked,
    showSuggestions: $<HTMLInputElement>('suggestions').checked,
    pinAnnotations: $<HTMLInputElement>('pin').checked,
    memoryEnabled: $<HTMLInputElement>('memory-on').checked,
    morningEnabled: $<HTMLInputElement>('morning-on').checked,
    agentPermissionMode: modeValue() as Settings['agentPermissionMode'],
    agentSmart: {
      navigation: $<HTMLInputElement>('smart-navigation').checked,
      apps: $<HTMLInputElement>('smart-apps').checked,
      media: $<HTMLInputElement>('smart-media').checked,
      search: $<HTMLInputElement>('smart-search').checked
    },
    updateChecks: $<HTMLInputElement>('update-on').checked,
    language: languageSelect.value,
    morningTime: $<HTMLInputElement>('morning-time').value || snap.settings.morningTime,
    typedTrigger: $<HTMLSelectElement>('typed').value as Settings['typedTrigger'],
    pttKeys: draft.ptt,
    askKeys: draft.ask
  }
  stopRecording()
  const r = await api.save(next)
  snap = await api.get()
  draft.ptt = snap.settings.pttKeys
  draft.ask = snap.settings.askKeys
  $<HTMLSelectElement>('typed').value = snap.settings.typedTrigger
  showHotkey()
  if (r.error) say(saveStatus, r.error, 'bad')
  else say(saveStatus, t('settings.saved'), 'ok')
  keyHelp()
})

// ---- Key recorder (issue 60, ADR 0019) ----
type Which = 'ptt' | 'ask'
/** The keys that Save sends. An empty list means the default. */
const draft: Record<Which, string[]> = { ptt: [], ask: [] }
const keyErrors: Record<Which, boolean> = { ptt: false, ask: false }
let recording: { which: Which; r: ChordRecorder } | null = null
const typedSelect = $<HTMLSelectElement>('typed')
const keyStatusOf = (w: Which): HTMLElement => $(`${w}-keys-status`)
/** Only the macOS key hook takes a modifier-only chord. */
const onHook = (): boolean => snap.hotkey.path === 'keyhook'
const pttInUse = (): readonly string[] => resolvePtt(draft.ptt, onHook())

function showKeys(): void {
  const custom = snap.hotkey.custom && snap.hotkey.path !== 'portal'
  if (custom) $('hotkey').textContent = chordLabel(pttInUse(), snap.hotkey.mac)
  $('ptt-change').hidden = !custom
  // Reset has no use while the default keys are in use, unless it clears an error.
  $('ptt-reset').hidden = !custom || !(draft.ptt.length || keyErrors.ptt)
  $('ask-reset').hidden = !(draft.ask.length || keyErrors.ask)
  $('ask-keys').textContent = chordLabel(resolveAsk(draft.ask), snap.hotkey.mac)
  const askHidden = !snap.hotkey.custom || typedSelect.value !== 'custom'
  $('ask-row').hidden = keyStatusOf('ask').hidden = askHidden
  // An ask error blocks Save only while the ask keys are in use.
  $<HTMLButtonElement>('save').disabled = keyErrors.ptt || (keyErrors.ask && !askHidden)
}

function showHotkey(): void {
  $('hotkey').textContent = snap.hotkey.label
  $('hotkey-status').textContent = snap.hotkey.status
  $('typed-status').textContent = snap.typedStatus
  // The system owns the keys on Wayland only, and there the user cannot record keys (ADR 0019).
  $('wayland-note').hidden = snap.hotkey.custom
  $('hotkey-how').setAttribute(
    'data-i18n',
    snap.hotkey.toggle ? 'settings.pressItToStart' : 'settings.holdItWhileYou'
  )
  applyI18n($('page-voice'))
  showKeys()
}

function startRecording(which: Which): void {
  stopRecording()
  recording = { which, r: new ChordRecorder() }
  // A bound key never reaches this window, so main lets the keys go while it records.
  void api.pauseKeys(true)
  // The path can change while the window is open (Accessibility allowed), so read it again.
  void api.get().then((s) => (snap.hotkey = s.hotkey))
  const hint = which === 'ask' || !onHook() ? ` ${t('keys.needsKeyHint')}` : ''
  say(keyStatusOf(which), t('keys.recording') + hint)
}

function stopRecording(): void {
  if (!recording) return
  recording = null
  void api.pauseKeys(false)
}

function setKeyError(which: Which, text: string): void {
  keyErrors[which] = !!text
  say(keyStatusOf(which), text, text ? 'bad' : '')
  showKeys()
}

function cancelRecording(): void {
  if (recording) setKeyError(recording.which, '')
  stopRecording()
}

function onRecordKey(type: 'down' | 'up', e: KeyboardEvent): void {
  if (!recording) return
  e.preventDefault()
  e.stopPropagation()
  if (e.repeat) return
  const out = recording.r.handle(type, e.code)
  if (out === null) return
  const which = recording.which
  stopRecording()
  // Escape alone cancels: the old keys stay.
  if (out === 'cancel') return setKeyError(which, '')
  const other =
    which === 'ptt'
      ? typedSelect.value === 'custom'
        ? resolveAsk(draft.ask)
        : undefined
      : pttInUse()
  const problem = chordProblem(out, { modifierOnly: which === 'ptt' && onHook(), other })
  if (problem) return setKeyError(which, t(CHORD_MESSAGES[problem]))
  draft[which] = out
  setKeyError(which, '')
}

window.addEventListener('keydown', (e) => onRecordKey('down', e), true)
window.addEventListener('keyup', (e) => onRecordKey('up', e), true)
window.addEventListener('blur', cancelRecording)
for (const w of ['ptt', 'ask'] as const) {
  $(`${w}-change`).addEventListener('click', () => startRecording(w))
  $(`${w}-reset`).addEventListener('click', () => {
    stopRecording()
    draft[w] = []
    // Reset hides itself, so the focus goes to its neighbour.
    $(`${w}-change`).focus()
    setKeyError(w, '')
  })
}
typedSelect.addEventListener('change', showKeys)
// The pills can turn themselves off while this window is open (issue 51). Save then keeps it.
api.onChanged((s) => {
  snap.settings = s
  $<HTMLInputElement>('suggestions').checked = s.showSuggestions
  setMode(s.agentPermissionMode)
})

function showUpdate(u: UpdateState): void {
  const status = $('update-status')
  const restart = $<HTMLButtonElement>('update-restart')
  const open = $<HTMLButtonElement>('update-open')
  restart.hidden = u.phase !== 'ready'
  open.hidden = u.phase !== 'available'
  $('update-note').hidden = u.phase === 'current'
  $<HTMLButtonElement>('update-now').disabled = u.kind === 'none' || u.phase === 'checking'
  if (u.kind === 'none') {
    $('update-note').textContent = t('settings.update.none')
  } else if (u.kind === 'notify') {
    $('update-note').textContent = t('settings.update.notify')
  }
  const text: Record<string, string> = {
    idle: '',
    checking: t('settings.update.checking'),
    current: t('settings.update.current'),
    error: u.phase === 'error' ? t('settings.update.error', { message: u.message }) : '',
    available:
      u.phase === 'available' ? t('settings.update.available', { version: u.version }) : '',
    downloading:
      u.phase === 'downloading' ? t('settings.update.downloading', { version: u.version }) : '',
    ready: u.phase === 'ready' ? t('settings.update.ready', { version: u.version }) : ''
  }
  say(status, text[u.phase] ?? '', u.phase === 'error' ? 'bad' : u.phase === 'current' ? 'ok' : '')
}
api.update.onState(showUpdate)
$('update-now').addEventListener('click', async () => showUpdate(await api.update.check()))
$('update-restart').addEventListener('click', () => api.update.restart())
$('update-open').addEventListener('click', () => api.update.openRelease())

/** Both pages with a model list show why the list is short. */
function showModelsNote(text: string): void {
  for (const id of ['models-note', 'voice-models-note']) $(id).textContent = text
}

async function init(): Promise<void> {
  snap = await api.get()
  const s = snap.settings
  draft.ptt = s.pttKeys
  draft.ask = s.askKeys
  $('cua-option').hidden = !navigator.userAgent.includes('Macintosh')
  $('mac-section').hidden = !navigator.userAgent.includes('Macintosh')
  void loadMac()
  $<HTMLInputElement>('cua-driver').checked = s.cuaDriver
  $<HTMLInputElement>('wake-word').checked = s.wakeWord
  $<HTMLInputElement>('follow').checked = s.followCursor
  $<HTMLInputElement>('captions').checked = s.showCaptions
  $<HTMLInputElement>('shortcut-hint').checked = s.showShortcutHint
  $<HTMLInputElement>('suggestions').checked = s.showSuggestions
  $<HTMLInputElement>('pin').checked = s.pinAnnotations
  $<HTMLInputElement>('memory-on').checked = s.memoryEnabled
  $<HTMLInputElement>('morning-on').checked = s.morningEnabled
  for (const c of SMART_CATEGORIES) $<HTMLInputElement>(`smart-${c}`).checked = s.agentSmart[c]
  setMode(s.agentPermissionMode)
  $<HTMLInputElement>('update-on').checked = s.updateChecks
  languageSelect.value = s.language
  showVoiceNote()
  showUpdate(await api.update.get())
  $<HTMLInputElement>('morning-time').value = s.morningTime
  typedSelect.value = s.typedTrigger
  showHotkey()
  combos.chat.set(s.chatModel)
  combos.stt.set(s.sttModel)
  combos.tts.set(s.ttsModel)
  voiceInput.value = s.ttsVoice
  keyHelp()
  try {
    const m = await api.listModels()
    live.chat = m.chat
    live.stt = m.stt
    live.tts = m.tts
    await loadVoices(s.ttsModel, s.ttsVoice)
    showModelsNote('')
  } catch {
    showModelsNote("Couldn't load the model lists (offline?). Your current choices still work.")
  }
}

// ---- memory: view, edit and clear ----

const profileBox = $<HTMLTextAreaElement>('profile')
const historyList = $<HTMLUListElement>('history')

/** One row of a list: a name with its help text on the left, and the controls on the right. */
function listRow(
  name: string,
  help: string,
  controls: HTMLElement[],
  tag: 'div' | 'label' = 'div'
): HTMLElement {
  const row = document.createElement(tag)
  row.className = 'row between'
  const what = document.createElement('span')
  what.className = 'what'
  const sub = document.createElement('small')
  sub.className = 'muted small'
  sub.textContent = help
  what.append(name, sub)
  const group = document.createElement('span')
  group.className = 'row'
  group.append(...controls)
  row.append(what, group)
  return row
}

function listItem(...rows: HTMLElement[]): HTMLLIElement {
  const li = document.createElement('li')
  li.append(...rows)
  return li
}

function renderHistory(entries: { id: string; at: string; summary: string }[]): void {
  $('history-empty').hidden = entries.length > 0
  historyList.replaceChildren(
    ...[...entries].reverse().map((e) => {
      const date = e.at.slice(0, 10)
      const del = appButton(t('settings.delete'), t('settings.deleteNote', { date }), async () => {
        await api.deleteMemoryEntry(e.id)
        void loadMemory()
        void loadApps()
      })
      return listItem(listRow(e.summary, date, [del]))
    })
  )
}

async function loadMemory(): Promise<void> {
  const m = await api.getMemory()
  profileBox.value = m.profile
  $('memory-note').textContent = t('settings.memoryNote', { dir: m.dir })
  renderHistory(m.history)
}

$('profile-save').addEventListener('click', async () => {
  profileBox.value = await api.saveProfile(profileBox.value)
  say($('profile-status'), t('settings.saved'), 'ok')
})

$('memory-clear').addEventListener('click', async () => {
  if (!window.confirm(t('settings.confirmForget'))) return
  await api.clearMemory()
  await loadMemory()
  say($('memory-status'), t('settings.memoryEmpty'), 'ok')
})

// ---- Browser ----
/** Shows the state. Returns a key of the list, so the caller can see a change (even a replace). */
async function loadBrowser(): Promise<string> {
  const b = await api.browser.get()
  $('browser-state').textContent = b.paired.length
    ? t('settings.browserPaired', {
        browsers: b.paired.map((p) => p.browser).join(', '),
        state: t(b.connected ? 'settings.connected' : 'settings.notConnected')
      })
    : t('settings.browserNone')
  return b.paired.map((p) => `${p.browser}@${p.at}`).join(',')
}

$('browser-install').addEventListener('click', async () => {
  const r = await api.browser.install()
  if (r.error) return say($('browser-install-status'), r.error, 'bad')
  say(
    $('browser-install-status'),
    r.browsers.length
      ? t('settings.browserReady', { browsers: r.browsers.join(', ') })
      : t('settings.browserNoneFound'),
    r.browsers.length ? 'ok' : 'bad'
  )
})

$('browser-pair').addEventListener('click', async () => {
  const before = await loadBrowser()
  const { code } = await api.browser.pair()
  $('browser-code').textContent = `${code.slice(0, 3)} ${code.slice(3)}`
  say($('browser-install-status'), t('settings.pairCode'), 'ok')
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
      const when =
        r.schedule.kind === 'daily'
          ? t('settings.routineDaily', { time: r.schedule.time })
          : t('settings.routineStartup')
      const row = listRow(r.name, `${when} · ${r.prompt}`, [
        appButton(t('settings.runNow'), t('settings.runNowAria', { name: r.name }), async () => {
          const err = await api.routines.run(r.id)
          say($('routine-status'), err ?? t('settings.started'), err ? 'bad' : 'ok')
        }),
        appButton(t('settings.remove'), t('settings.removeAria', { name: r.name }), async () => {
          await api.routines.remove(r.id)
          void loadRoutines()
        })
      ])
      return listItem(row)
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
  sayAdded($('routine-status'), err, t('settings.saved'))
  if (err) return
  name.value = prompt.value = ''
  void loadRoutines()
})

$('morning-now').addEventListener('click', async () => {
  say($('morning-status'), t('settings.lookingAtScreen'), 'ok')
  const n = await api.routines.morningNow()
  say(
    $('morning-status'),
    n ? tn('settings.showingIdeas', n) : t('settings.noIdeas'),
    n ? 'ok' : ''
  )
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

/** The "Trust the read-only marks" switch of one server. It is off until the user turns it on. */
function trustToggle(id: string, name: string, on: boolean): HTMLElement {
  const label = t('settings.trustAria', { name })
  const box = document.createElement('input')
  box.type = 'checkbox'
  box.setAttribute('role', 'switch')
  box.checked = on
  box.setAttribute('aria-label', label)
  box.addEventListener('change', () => void api.mcp.setTrust(id, box.checked))
  return listRow(label, t('settings.trustWarning'), [box], 'label')
}

async function loadApps(): Promise<void> {
  const list = await api.mcp.list()
  $('apps-empty').hidden = list.length > 0
  appsList.replaceChildren(
    ...list.map((s) => {
      const where = s.transport === 'stdio' ? [s.command, ...s.args].join(' ') : s.url
      const buttons: HTMLButtonElement[] = [
        appButton(t('settings.test'), t('settings.testAria', { name: s.name }), async () => {
          say($('app-status'), t('settings.connecting'), 'ok')
          const r = await api.mcp.test(s.id)
          say($('app-status'), r.message, r.ok ? 'ok' : 'bad')
        })
      ]
      if (s.transport === 'http' && s.auth === 'oauth') {
        buttons.push(
          appButton(
            t(s.hasSecret ? 'settings.signInAgain' : 'settings.signIn'),
            t('settings.signInAria', { name: s.name }),
            async () => {
              say($('app-status'), t('settings.finishSignIn'), 'ok')
              const r = await api.mcp.signIn(s.id)
              say($('app-status'), r.message, r.ok ? 'ok' : 'bad')
              void loadApps()
            }
          )
        )
      }
      buttons.push(
        appButton(t('settings.remove'), t('settings.removeAria', { name: s.name }), async () => {
          await api.mcp.remove(s.id)
          void loadApps()
        })
      )
      return listItem(listRow(s.name, where, buttons), trustToggle(s.id, s.name, s.trustReadOnly))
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
  sayAdded($('app-status'), err, t('settings.appAdded'))
  if (err) return
  name.value = target.value = appToken.value = ''
  void loadApps()
})

$('tour').addEventListener('click', () => api.openOnboarding())

void init()
void loadMemory()
void loadApps()
void loadRoutines()
void loadBrowser()

// The side menu: a link opens its page, and the open page has the highlighter (issue 29).
const content = document.querySelector('main') as HTMLElement
const pages = [...content.querySelectorAll<HTMLElement>(':scope > section')]
const menuLinks = [...document.querySelectorAll<HTMLAnchorElement>('.menu a')]
const findInput = $<HTMLInputElement>('find')
/** The page that shows again when the search ends. */
let lastPage = 'models'
function openPage(id: string): void {
  if (id !== 'results') lastPage = id
  // A hidden recorder would still take each key.
  cancelRecording()
  // A refused key blocks Save, and only Voice and keys shows why. The draft keeps the old keys.
  for (const w of ['ptt', 'ask'] as const) if (keyErrors[w]) setKeyError(w, '')
  markCurrent(menuLinks, showPage(pages, `page-${id}`))
  content.scrollTop = 0
}
/** Opens a page from a control. The Tab position goes to the heading, as with a hash jump. */
function goTo(id: string): void {
  endSearch(id)
  $(`h-${id}`).focus()
}
for (const a of menuLinks) {
  a.addEventListener('click', (e) => {
    e.preventDefault()
    goTo(a.hash.slice('#h-'.length))
  })
}

// The search. The rows come from the page at each search, so the language and the hidden rows are current.
interface PageRow extends SettingRow {
  id: string
  el: HTMLElement
}
function settingRows(): PageRow[] {
  return pages.flatMap((section) =>
    [...section.querySelectorAll<HTMLElement>('[data-setting]')]
      // A page that does not show is hidden too, but its rows count.
      .filter((el) => [null, section].includes(el.closest<HTMLElement>('[hidden]')))
      .map((el) => ({
        el,
        id: section.id.slice('page-'.length),
        label: (
          el.querySelector('legend, summary, h3, .what > :first-child') ?? el
        ).textContent.trim(),
        page: section.querySelector('h2')!.textContent,
        words: (el.dataset['find'] ?? '')
          .split(' ')
          .map((k) => t(k as MessageKey))
          .join(' ')
      }))
  )
}

function endSearch(id: string): void {
  findInput.value = ''
  $('find-status').textContent = ''
  openPage(id)
}

function openSetting({ id, el }: PageRow): void {
  endSearch(id)
  const form = el.closest('details')
  if (form) form.open = true
  // Of a radio group, the chosen button takes the focus, as with Tab.
  const control = [
    ...el.querySelectorAll<HTMLElement>(
      'input:enabled:not([type=radio]:not(:checked)), select:enabled, textarea:enabled, button:enabled'
    )
  ].find((c) => c.checkVisibility())
  ;(control ?? $(`h-${id}`)).focus({ preventScroll: true })
  el.scrollIntoView({ block: 'center' })
}

function resultItem(row: PageRow): HTMLElement {
  const name = document.createElement('span')
  name.textContent = row.label
  const where = document.createElement('span')
  where.className = 'muted small'
  where.textContent = row.page
  const b = document.createElement('button')
  b.type = 'button'
  b.append(name, where)
  b.addEventListener('click', () => openSetting(row))
  const li = document.createElement('li')
  li.append(b)
  return li
}

function search(): void {
  const query = findInput.value.trim()
  if (!query) {
    $('find-status').textContent = ''
    if (!$('page-results').hidden) openPage(lastPage)
    return
  }
  const found = findSettings(settingRows(), query)
  $('results').replaceChildren(...found.map(resultItem))
  $('no-match').hidden = found.length > 0
  $('no-match-text').textContent = t('settings.noSettingMatches', { query })
  $('find-status').textContent = tn('settings.found', found.length)
  openPage('results')
}
// Chromium clears a search field on Escape and sends `input`.
findInput.addEventListener('input', search)
findInput.addEventListener('keydown', (e) => {
  // Escape in a composition belongs to the input method.
  if (e.key === 'Escape' && e.isComposing) e.preventDefault()
})
// A key recorder that waits would take each typed letter.
findInput.addEventListener('focus', cancelRecording)
