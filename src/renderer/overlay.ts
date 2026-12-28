import type {
  AnnotationItem,
  BubbleMessage,
  BuddyState,
  ControlState,
  OverlayConfig,
  PointMessage
} from '../shared/ipc'
import { ClipPlayer, Recorder, micErrorMessage } from './mic'
import { applyI18n, setRich, switchLocale, t } from './i18n'

applyI18n()
import { Annotations } from './annotations'

// One overlay window covers each display. The primary one also owns the mic and the voice.
const query = new URLSearchParams(location.search)
const myDisplay = Number(query.get('display'))
const isPrimary = query.get('primary') === '1'
document.body.classList.toggle('primary', isPrimary)

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T
const buddy = $<HTMLDivElement>('buddy')
const label = $<HTMLDivElement>('label')
const hud = $<HTMLPreElement>('hud')
const bubble = $<HTMLDivElement>('bubble')
const bars = Array.from(document.querySelectorAll<HTMLElement>('.bars i'))
const trail = document.getElementById('trail') as unknown as SVGSVGElement
const trailPath = document.getElementById('trail-path') as unknown as SVGPathElement
const annotations = new Annotations(
  document.getElementById('ann') as unknown as SVGSVGElement,
  $<HTMLDivElement>('ann-labels')
)

let config: OverlayConfig = {
  followCursor: true,
  showCaptions: true,
  showShortcutHint: true,
  hotkeyLabel: 'Ctrl+Alt+Space',
  hotkeyToggle: false,
  hud: false
}
const drawHint = (): void =>
  setRich(
    $('hint'),
    t(config.wakeWord ? 'overlay.wake' : config.hotkeyToggle ? 'overlay.toggle' : 'overlay.hold', {
      hotkey: config.hotkeyLabel
    })
  )
drawHint()
/** Where the buddy lives when idle: the cursor tip, or a fixed spot if not following. */
let home = { x: 0, y: 0 }
let pos = { x: 0, y: 0 }
let pointing = false
let bubbleTimer: number | undefined
let dimTimer: number | undefined
let returnTimer: number | undefined
/** True while the pointer is on another display: this overlay hides the robin. */
let away = false

const BIRD = 56
const BIRD_OFFSET = 24

function place(x: number, y: number): void {
  pos = { x, y }
  buddy.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`
  placeBubble()
}

/** Idle buddy fades to 60% after 10 s without moving. */
function wake(): void {
  buddy.classList.remove('dim')
  window.clearTimeout(dimTimer)
  dimTimer = window.setTimeout(() => buddy.classList.add('dim'), 10_000)
}

function homePos(): { x: number; y: number } {
  return config.followCursor ? home : { x: window.innerWidth - 240, y: window.innerHeight - 140 }
}

function setAway(v: boolean): void {
  away = v
  document.body.classList.toggle('away', v)
}

let cursor: { x: number; y: number } | null = null
window.openrobin.onBuddyMove((m) => {
  cursor = m.displayId === myDisplay ? m : null
  // The robin lives on the display that holds the pointer. The fixed corner is on the primary.
  setAway(
    m.source === 'fixed-corner' || !config.followCursor ? !isPrimary : m.displayId !== myDisplay
  )
  if (away) {
    if (pointing) endPointing()
    return
  }
  const moved = m.x !== home.x || m.y !== home.y
  home = { x: m.x, y: m.y }
  label.textContent = m.source === 'fixed-corner' ? 'fixed corner (cursor unknown)' : ''
  if (pointing) return
  if (config.followCursor) {
    place(m.x, m.y)
    if (moved) wake()
  } else if (pos.x === 0 && pos.y === 0) {
    const h = homePos()
    place(h.x, h.y)
  }
})

let control: ControlState | null = null
const drawControl = (): void => {
  if (!control) return
  $<HTMLDivElement>('control').hidden = !control.on
  $<HTMLSpanElement>('control-text').textContent = t('overlay.inControl', { hint: control.hint })
}
const agentPointer = $<HTMLDivElement>('agent-pointer')
function drawAgentPointer({ on, target }: ControlState): void {
  agentPointer.getAnimations({ subtree: true }).forEach((animation) => animation.cancel())
  agentPointer.hidden = !on || target?.displayId !== myDisplay
  if (!target || agentPointer.hidden) return
  const { x, y } = target
  agentPointer.style.left = x + 'px'
  agentPointer.style.top = y + 'px'
  agentPointer.classList.toggle('from-right', x < 96)
  agentPointer.classList.toggle('from-top', y > window.innerHeight - 68)
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const dx = (cursor?.x ?? x) - x
  const dy = (cursor?.y ?? y) - y
  const duration = Math.min(180, Math.round(Math.hypot(dx, dy) * 0.45))
  if (duration) {
    agentPointer.animate(
      [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0,0)' }],
      { duration, easing: 'cubic-bezier(.2,.8,.25,1)' }
    )
  }
  agentPointer.querySelector('i')?.animate(
    [
      { transform: 'scale(.25)', opacity: 1 },
      { transform: 'scale(1.45)', opacity: 0 }
    ],
    { duration: 360, delay: duration }
  )
}

window.openrobin.onControl((c) => {
  drawAgentPointer(c)
  control = c
  drawControl()
})

// A language change draws the texts again. The window is not reloaded: it holds the live state.
window.openrobin.onLocale((code) => {
  switchLocale(code)
  applyI18n()
  drawHint()
  drawControl()
})

window.openrobin.onPttState(() => wake())

let syncWake = (): void => {}
window.openrobin.onBuddyState((s: BuddyState) => {
  document.body.dataset['state'] = s
  wake()
})

window.openrobin.onStatus((lines) => {
  hud.textContent = Object.entries(lines)
    .map(([k, v]) => `${k}: ${v}`)
    .join('\n')
  document.body.classList.toggle('demo', lines['session'] === 'demo')
})

window.openrobin.onConfig((c) => {
  config = c
  syncWake()
  drawHint()
  $('hint').hidden = !c.showShortcutHint
  document.body.classList.toggle('hud-on', c.hud)
  const h = homePos()
  if (!pointing && !c.followCursor) place(h.x, h.y)
})

// ---- microphone + audio (primary overlay only) ----

let clipRun = 0
const player = new ClipPlayer((e) => window.openrobin.sendClipEvent({ run: clipRun, ...e }))

if (isPrimary) {
  const recorder = new Recorder((rms) => {
    // Map RMS (speech is roughly 0.02-0.3) to 5 bars with a little per-bar variation.
    const level = Math.min(1, rms * 6)
    bars.forEach((b, i) => {
      const k = 0.45 + 0.55 * Math.sin((i + 1) * 1.7 + performance.now() / 90) ** 2
      b.style.height = `${3 + Math.round(11 * level * k)}px`
    })
  })
  const monitor = new Recorder(() => {})
  let monitoring = false
  let manual = false
  syncWake = () => {
    const enabled = !!config.wakeWord && !manual
    if (enabled === monitoring) return
    monitoring = enabled
    if (!enabled) {
      monitor.cancel()
      window.openrobin.sendWakeFrame(null)
      return
    }
    void monitor.monitor(window.openrobin.sendWakeFrame).catch((error: unknown) => {
      monitoring = false
      monitor.cancel()
      window.openrobin.sendWakeFrame(null)
      config.wakeWord = false
      drawHint()
      showBubble({ kind: 'error', text: micErrorMessage(error) })
    })
  }
  window.openrobin.onMic(({ cmd }) => {
    if (cmd === 'wake-off') {
      config.wakeWord = false
      drawHint()
      syncWake()
      return
    }
    if (cmd === 'chime') return monitor.chime()
    manual = cmd === 'start'
    if (manual) syncWake()
    if (cmd === 'start') {
      player.warm()
      recorder.start()
    } else if (cmd === 'cancel') recorder.cancel()
    else void recorder.stop().then((r) => window.openrobin.sendMicResult(r))
  })
  window.openrobin.onClip((c) => {
    clipRun = c.run
    player.enqueue(c.id, c.mp3, c.silentMs)
  })
  window.openrobin.onStopAudio(() => player.stop())
}

// ---- caption bubble ----

function placeBubble(): void {
  if (!bubble.classList.contains('show')) return
  const w = bubble.offsetWidth
  const h = bubble.offsetHeight
  const birdX = pos.x + BIRD_OFFSET
  const birdY = pos.y + BIRD_OFFSET
  const flip = birdX + BIRD + 8 + w > window.innerWidth - 8
  let x = flip ? birdX - 8 - w : birdX + BIRD + 8
  let y = birdY - 6
  x = Math.max(8, Math.min(x, window.innerWidth - w - 8))
  y = Math.max(8, Math.min(y, window.innerHeight - h - 8))
  bubble.classList.toggle('flip', flip)
  bubble.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`
}

function hideBubble(): void {
  window.clearTimeout(bubbleTimer)
  bubble.classList.remove('show')
}

function showBubble(b: BubbleMessage | null): void {
  window.clearTimeout(bubbleTimer)
  if (!b || (b.kind === 'answer' && !config.showCaptions)) return hideBubble()
  bubble.textContent = b.text
  // shortcut: main sends "loop.noSpeech" as 'info' (issue 32), so its text marks it as an error.
  // Send it as 'error' in src/main/loop.ts, then remove the text check.
  bubble.classList.toggle('error', b.kind === 'error' || b.text === t('loop.noSpeech'))
  bubble.classList.add('show')
  placeBubble()
  wake()
  if (!b.sticky) bubbleTimer = window.setTimeout(hideBubble, b.ttlMs ?? 6000)
}
window.openrobin.onBubble(showBubble)

// ---- pointing: the robin flies to the spot and back. The ring is an annotation. ----

const FLY_MS = 800

function endPointing(): void {
  window.clearTimeout(returnTimer)
  trail.classList.remove('show')
  buddy.classList.remove('flying')
  pointing = false
  document.body.classList.remove('pointing', 'mirror')
  const h = homePos()
  place(h.x, h.y)
}

window.openrobin.onPoint((p: PointMessage | null) => {
  if (!p) return endPointing()
  if (p.displayId !== myDisplay || away) return
  window.clearTimeout(returnTimer)
  wake()
  pointing = true
  document.body.classList.add('pointing')
  document.body.classList.toggle('mirror', p.x + 8 > pos.x)
  // Park the bird just below-right of the target so the beak points at the ring.
  const ax = Math.max(0, Math.min(p.x + 8, window.innerWidth - BIRD_OFFSET - BIRD - 8))
  const ay = Math.max(0, Math.min(p.y + 8, window.innerHeight - BIRD_OFFSET - BIRD - 8))
  const from = { x: pos.x + BIRD_OFFSET + BIRD / 2, y: pos.y + BIRD_OFFSET + BIRD / 2 }
  const to = { x: ax + BIRD_OFFSET + BIRD / 2, y: ay + BIRD_OFFSET + BIRD / 2 }
  trailPath.setAttribute('d', `M ${from.x} ${from.y} L ${to.x} ${to.y}`)
  trail.classList.add('show')
  buddy.classList.add('flying')
  place(ax, ay)
  window.setTimeout(() => trail.classList.remove('show'), FLY_MS + 300)
  // A new POINT restarts this timer, so the robin stays until the last one is done.
  returnTimer = window.setTimeout(() => {
    const h = homePos()
    place(h.x, h.y) // flies back (the .flying transition is still on)
    returnTimer = window.setTimeout(endPointing, FLY_MS + 50)
  }, FLY_MS + p.holdMs)
})

// ---- annotations: rings, boxes, arrows and lines that fade out ----

window.openrobin.onAnnotate((items: AnnotationItem[] | null) => {
  if (!items) return annotations.clear()
  for (const item of items) annotations.add(item)
})

window.openrobin.onAnnotateMove((moves) => {
  for (const m of moves) annotations.update(m.id, m.shape)
})
window.openrobin.onAnnotateDrop((ids) => ids.forEach((id) => annotations.drop(id)))

wake()
