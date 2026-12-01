import type { OnboardingSnapshot } from '../shared/ipc'

const api = window.openrobinOnboarding
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T

const STEPS = [
  'step-key',
  'step-mic',
  'step-screen',
  'step-keys',
  'step-morning',
  'step-demo'
] as const
let index = 0
let snap: OnboardingSnapshot

function say(el: HTMLElement, text: string, kind: 'ok' | 'bad' | '' = ''): void {
  el.textContent = text
  el.className = `status ${kind}`
}

// ---- stepper ----

const dots = $<HTMLOListElement>('dots')
dots.replaceChildren(...STEPS.map(() => document.createElement('li')))

function show(i: number): void {
  index = Math.max(0, Math.min(STEPS.length - 1, i))
  STEPS.forEach((id, n) => {
    $(id).hidden = n !== index
    const dot = dots.children[n] as HTMLElement
    dot.className = n < index ? 'done' : n === index ? 'now' : ''
  })
  $('back').hidden = index === 0
  $('next').textContent = index === STEPS.length - 1 ? 'Finish' : 'Next'
  api.setStep(index)
  if (index !== 1) stopMic()
  if (index === 3) void loadShortcuts()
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
$('get-key').addEventListener('click', (e) => {
  e.preventDefault()
  api.openExternal('https://openrouter.ai/keys')
})

$('test-key').addEventListener('click', async () => {
  const btn = $<HTMLButtonElement>('test-key')
  const out = $('key-status')
  btn.disabled = true
  say(out, 'Testing…')
  try {
    const r = await api.testKey(keyInput.value)
    if (!r.ok) return say(out, r.message, 'bad')
    const typed = keyInput.value.trim()
    if (typed) {
      const err = await api.saveKey(typed)
      if (err) return say(out, `${r.message} It could not be stored: ${err}`, 'bad')
      keyInput.value = ''
      say(out, `${r.message} Stored in your system keychain.`, 'ok')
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
    return say(
      out,
      'The system blocked the microphone. Allow OpenRobin in your system privacy settings, then try again.',
      'bad'
    )
  }
  try {
    micStream = await navigator.mediaDevices.getUserMedia({ audio: true })
  } catch (e) {
    return say(out, `No microphone could be opened: ${(e as Error).message}`, 'bad')
  }
  micCtx = new AudioContext()
  const analyser = micCtx.createAnalyser()
  analyser.fftSize = 1024
  micCtx.createMediaStreamSource(micStream).connect(analyser)
  const buf = new Float32Array(analyser.fftSize)
  const started = Date.now()
  let peak = 0
  say(out, 'Say a few words…')
  micTimer = window.setInterval(() => {
    analyser.getFloatTimeDomainData(buf)
    let sum = 0
    for (const v of buf) sum += v * v
    const rms = Math.sqrt(sum / buf.length)
    peak = Math.max(peak, rms)
    ;($('meter') as HTMLElement).style.width = `${Math.min(100, Math.round(rms * 600))}%`
    if (peak > 0.02) say(out, 'I can hear you.', 'ok')
    else if (Date.now() - started > 4000) {
      say(out, "I can't hear anything. Is the microphone muted, or is another one selected?", 'bad')
    }
  }, 80)
})

// ---- macOS permissions (the buttons show only on a Mac) ----

const OFF = ['denied', 'restricted']

/** Show the state of Microphone, Screen Recording and Accessibility. */
async function showMacState(): Promise<void> {
  const p = await api.macPermissions()
  if (OFF.includes(p.microphone)) {
    say(
      $('mic-status'),
      'The microphone is off for OpenRobin. Open the settings and turn it on.',
      'bad'
    )
  }
  if (OFF.includes(p.screen)) {
    say(
      $('screen-status'),
      'Screen Recording is off for OpenRobin. Turn it on, then start OpenRobin again.',
      'bad'
    )
  }
  say(
    $('access-status'),
    p.accessibility
      ? 'Accessibility is on.'
      : 'Accessibility is off. Until you turn it on, push-to-talk needs a longer press and the double tap does not work.',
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

// ---- 3. screen ----

$('test-screen').addEventListener('click', async () => {
  const btn = $<HTMLButtonElement>('test-screen')
  btn.disabled = true
  say($('screen-status'), 'Taking one screenshot…')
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
            textContent: 'The desktop lists none yet.'
          })
        ]
      : list.map((s) => {
          const li = document.createElement('li')
          const name = document.createElement('span')
          name.textContent = s.description
          const keys = document.createElement('kbd')
          keys.textContent = s.trigger || 'not set'
          li.append(name, keys)
          return li
        }))
  )
}

$('configure').addEventListener('click', async () => {
  const ok = await api.configureShortcuts()
  $('configure-status').textContent = ok
    ? 'The desktop opened its shortcut editor.'
    : 'Your desktop cannot open the editor from here. Use System Settings › Shortcuts › OpenRobin.'
  void loadShortcuts()
})

api.onPtt((down) => {
  const live = $('ptt-live')
  if (down) say(live, 'Key down: OpenRobin hears the shortcut.', 'ok')
  else {
    say(live, 'It works. The shortcut sends key down and key up.', 'ok')
  }
})

const morning = $<HTMLInputElement>('morning-on')
morning.addEventListener('change', async () => {
  morning.disabled = true
  try {
    morning.checked = await api.setMorning(morning.checked)
    $('morning-status').textContent = morning.checked
      ? 'Morning suggestions are on.'
      : 'Morning suggestions are off.'
  } finally {
    morning.disabled = false
  }
})

const typed = $<HTMLSelectElement>('typed')
typed.addEventListener('change', async () => {
  $('typed-status').textContent = await api.setTypedTrigger(
    typed.value as OnboardingSnapshot['typedTrigger']
  )
})

// ---- 5. demo ----

$('demo').addEventListener('click', async () => {
  const btn = $<HTMLButtonElement>('demo')
  btn.disabled = true
  say($('demo-status'), 'Asking…')
  try {
    const ok = await api.runDemo()
    if (ok)
      say($('demo-status'), 'Done. If you saw the robin point at something, it all works.', 'ok')
    else {
      say(
        $('demo-status'),
        'The demo did not finish. Check your key (step 1) and your connection, then try again.',
        'bad'
      )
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
  $('ptt-label-2').textContent = snap.hotkeyLabel
  typed.value = snap.typedTrigger
  morning.checked = snap.morningEnabled
  $('typed-status').textContent = snap.typedStatus
  say(
    $('key-status'),
    snap.key.source === 'none'
      ? 'No key yet.'
      : snap.key.source === 'keychain'
        ? 'A key is stored in your system keychain.'
        : 'Using OPENROUTER_API_KEY from the environment (dev).',
    snap.key.source === 'none' ? '' : 'ok'
  )
  if (snap.platform === 'darwin') {
    $('screen-help').textContent +=
      ' macOS asks for Screen Recording permission. Turn it on, then start OpenRobin again.'
    for (const id of ['mac-mic', 'mac-screen', 'mac-access']) $(id).hidden = false
    void showMacState()
  } else if (snap.wayland) {
    $('screen-help').textContent +=
      ' On KDE no prompt appears. On other Wayland desktops, the system asks which screen to share.'
  }
  show(0)
}

void init()
