import type { OnboardingSnapshot } from '../shared/ipc'
import type { MessageKey } from '../shared/i18n'
import { SHORTCUT_STEP, TOUR_STEPS as STEPS } from '../shared/onboarding'
import { applyI18n, onExternalLink, setRich, t } from './i18n'

applyI18n()
onExternalLink((url) => window.openrobinOnboarding.openExternal(url))

const api = window.openrobinOnboarding
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T

let index = 0
let snap: OnboardingSnapshot

function say(el: HTMLElement, text: string, kind: 'ok' | 'bad' | '' = ''): void {
  el.textContent = text
  el.className = `status ${kind}`
}

// ---- stepper ----

const progress = $<HTMLOListElement>('progress')

function show(i: number): void {
  index = Math.max(0, Math.min(STEPS.length - 1, i))
  STEPS.forEach((id, n) => {
    $(id).hidden = n !== index
    const item = progress.children[n] as HTMLElement
    item.className = n < index ? 'done' : ''
    if (n === index) item.setAttribute('aria-current', 'step')
    else item.removeAttribute('aria-current')
  })
  $('step-of').textContent = t('onboarding.stepOf', { n: index + 1, total: STEPS.length })
  $('back').hidden = index === 0
  const last = index === STEPS.length - 1
  // macOS: the tour asks for the Screen Recording restart only here, at the end (ADR 0012).
  $('next').textContent = t(
    !last ? 'onboarding.next' : snap.restartAtEnd ? 'onboarding.finishRestart' : 'onboarding.finish'
  )
  api.setStep(index)
  if (index !== 1) stopMic()
  if (index === SHORTCUT_STEP) void loadShortcuts()
  const heading = $(STEPS[index] as string).querySelector('h2') as HTMLElement
  heading.tabIndex = -1
  heading.focus()
}

$('back').addEventListener('click', () => show(index - 1))
$('next').addEventListener('click', () => {
  if (index === STEPS.length - 1) api.finish(false)
  else show(index + 1)
})
$('skip').addEventListener('click', () => api.finish(true))
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') api.finish(true)
})

// ---- 1. key ----

const keyInput = $<HTMLInputElement>('key')

$('test-key').addEventListener('click', async () => {
  const btn = $<HTMLButtonElement>('test-key')
  const out = $('key-status')
  btn.disabled = true
  say(out, t('onboarding.testing'))
  try {
    const r = await api.testKey(keyInput.value)
    if (!r.ok) return say(out, r.message, 'bad')
    const typed = keyInput.value.trim()
    if (typed) {
      const err = await api.saveKey(typed)
      if (err)
        return say(out, t('onboarding.keyNotStored', { message: r.message, error: err }), 'bad')
      keyInput.value = ''
      say(out, t('onboarding.keyStored', { message: r.message }), 'ok')
    } else {
      say(out, r.message, 'ok')
    }
  } finally {
    btn.disabled = false
  }
})

// ---- 2. microphone ----

let micStream: MediaStream | null = null
let micCtx: AudioContext | null = null
let micTimer: number | undefined

function stopMic(): void {
  window.clearInterval(micTimer)
  micStream?.getTracks().forEach((t) => t.stop())
  void micCtx?.close()
  micStream = null
  micCtx = null
  ;($('meter') as HTMLElement).style.width = '0'
}

$('test-mic').addEventListener('click', async () => {
  const out = $('mic-status')
  stopMic()
  const access = await api.micAccess()
  if (access === 'denied') {
    return say(out, t('onboarding.micBlocked'), 'bad')
  }
  try {
    micStream = await navigator.mediaDevices.getUserMedia({ audio: true })
  } catch (e) {
    return say(out, t('onboarding.micOpenFailed', { error: (e as Error).message }), 'bad')
  }
  micCtx = new AudioContext()
  const analyser = micCtx.createAnalyser()
  analyser.fftSize = 1024
  micCtx.createMediaStreamSource(micStream).connect(analyser)
  const buf = new Float32Array(analyser.fftSize)
  const started = Date.now()
  let peak = 0
  say(out, t('onboarding.sayWords'))
  micTimer = window.setInterval(() => {
    analyser.getFloatTimeDomainData(buf)
    let sum = 0
    for (const v of buf) sum += v * v
    const rms = Math.sqrt(sum / buf.length)
    peak = Math.max(peak, rms)
    ;($('meter') as HTMLElement).style.width = `${Math.min(100, Math.round(rms * 600))}%`
    if (peak > 0.02) say(out, t('onboarding.hearYou'), 'ok')
    else if (Date.now() - started > 4000) {
      say(out, t('onboarding.cantHear'), 'bad')
    }
  }, 80)
})

// ---- macOS permissions (the buttons show only on a Mac) ----

const OFF = ['denied', 'restricted']

/** Show the state of Microphone, Screen Recording and Accessibility. */
async function showMacState(): Promise<void> {
  const p = await api.macPermissions()
  if (OFF.includes(p.microphone)) {
    say($('mic-status'), t('onboarding.macMicOff'), 'bad')
  }
  $('app-drag').hidden = !snap.appDrag || p.screen === 'granted'
  $('app-drag-access').hidden = !snap.appDrag || p.accessibility
  if (OFF.includes(p.screen)) {
    say($('screen-status'), t('onboarding.macScreenOff'), 'bad')
  }
  say(
    $('access-status'),
    p.accessibility ? t('onboarding.accessOn') : t('onboarding.accessOff'),
    p.accessibility ? 'ok' : 'bad'
  )
}

$('open-mic-pane').addEventListener('click', () => void api.openMacPane('microphone'))
$('open-screen-pane').addEventListener('click', () => void api.openMacPane('screen'))
$('open-access-pane').addEventListener('click', () => void api.openMacPane('accessibility'))
$('ask-access').addEventListener('click', async () => {
  await api.promptAccessibility()
  await showMacState()
})
window.addEventListener('focus', () => {
  if (snap?.platform === 'darwin') void showMacState()
})

// The main process starts a file drag in place of the drag of the page (ADR 0005).
function onAppDrag(id: string, statusId: string, failed: MessageKey): void {
  $(id).addEventListener('dragstart', async (e) => {
    e.preventDefault()
    const started = await api.startAppDrag().catch(() => false)
    if (!started) say($(statusId), t(failed), 'bad')
  })
}
onAppDrag('app-drag', 'screen-status', 'onboarding.dragFailed')
onAppDrag('app-drag-access', 'access-status', 'onboarding.dragFailedAccess')

// ---- 3. screen ----

$('test-screen').addEventListener('click', async () => {
  const btn = $<HTMLButtonElement>('test-screen')
  btn.disabled = true
  say($('screen-status'), t('onboarding.takingShot'))
  try {
    const r = await api.testCapture()
    say($('screen-status'), r.message, r.ok ? 'ok' : 'bad')
  } finally {
    btn.disabled = false
  }
})

// ---- 4. shortcuts ----

async function loadShortcuts(): Promise<void> {
  if (!snap.wayland) return
  const list = await api.shortcuts()
  $('portal').hidden = false
  $('portal-list').replaceChildren(
    ...(list.length === 0
      ? [
          Object.assign(document.createElement('li'), {
            textContent: t('onboarding.noShortcuts')
          })
        ]
      : list.map((s) => {
          const li = document.createElement('li')
          const name = document.createElement('span')
          name.textContent = s.description
          const keys = document.createElement('kbd')
          keys.textContent = s.trigger || t('onboarding.notSet')
          li.append(name, keys)
          return li
        }))
  )
}

$('configure').addEventListener('click', async () => {
  const ok = await api.configureShortcuts()
  $('configure-status').textContent = ok
    ? t('onboarding.editorOpened')
    : t('onboarding.editorFailed')
  void loadShortcuts()
})

api.onPtt((down) => {
  const live = $('ptt-live')
  const toggle = snap?.hotkeyToggle
  if (down) say(live, t(toggle ? 'onboarding.keyDownToggle' : 'onboarding.keyDown'), 'ok')
  else {
    say(live, t(toggle ? 'onboarding.keyWorksToggle' : 'onboarding.keyWorks'), 'ok')
  }
})

const morning = $<HTMLInputElement>('morning-on')
morning.addEventListener('change', async () => {
  morning.disabled = true
  try {
    morning.checked = await api.setMorning(morning.checked)
    $('morning-status').textContent = morning.checked
      ? t('onboarding.morningOn')
      : t('onboarding.morningOff')
  } finally {
    morning.disabled = false
  }
})

const typed = $<HTMLFieldSetElement>('typed')
typed.addEventListener('change', async (e) => {
  $('typed-status').textContent = await api.setTypedTrigger(
    (e.target as HTMLInputElement).value as OnboardingSnapshot['typedTrigger']
  )
})

// ---- 5. demo ----

$('demo').addEventListener('click', async () => {
  const btn = $<HTMLButtonElement>('demo')
  btn.disabled = true
  say($('demo-status'), t('onboarding.asking'))
  try {
    const r = await api.runDemo()
    if (r === 'ok') say($('demo-status'), t('onboarding.demoOk'), 'ok')
    else {
      const key = r === 'restart' ? 'onboarding.restartToFinish' : 'onboarding.demoFailed'
      say($('demo-status'), t(key), 'bad')
    }
  } catch (e) {
    say($('demo-status'), (e as Error).message, 'bad')
  } finally {
    btn.disabled = false
  }
})

async function init(): Promise<void> {
  snap = await api.get()
  $('ptt-label').textContent = snap.hotkeyLabel
  const toggle = snap.hotkeyToggle
  if (toggle) {
    // The data-i18n key changes too, so a language change keeps the toggle text.
    $('ptt-mode').setAttribute('data-i18n', 'onboarding.pushToTalkToggle')
    $('ptt-live').setAttribute('data-i18n', 'onboarding.pressTheShortcutNow')
    applyI18n($('step-keys'))
  }
  const later = toggle ? 'onboarding.laterToggle' : 'onboarding.laterHold'
  setRich($('later'), t(later, { hotkey: snap.hotkeyLabel }))
  for (const r of typed.querySelectorAll('input')) r.checked = r.value === snap.typedTrigger
  morning.checked = snap.morningEnabled
  $('typed-status').textContent = snap.typedStatus
  say(
    $('key-status'),
    snap.key.source === 'none'
      ? t('onboarding.noKey')
      : snap.key.source === 'stored'
        ? t('onboarding.keyInKeychain')
        : t('onboarding.keyFromEnv'),
    snap.key.source === 'none' ? '' : 'ok'
  )
  if (snap.platform === 'darwin') {
    $('screen-help').textContent += ' ' + t('onboarding.screenHelpMac')
    for (const id of ['mac-mic', 'mac-screen', 'mac-access']) $(id).hidden = false
    void showMacState()
  } else if (snap.wayland) {
    $('screen-help').textContent += ' ' + t('onboarding.screenHelpWayland')
  }
  $('restart-note').hidden = !snap.restartAtEnd
  show(snap.startStep)
}

void init()
