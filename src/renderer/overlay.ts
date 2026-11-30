import type { BubbleMessage, BuddyState, OverlayConfig, PointMessage } from '../shared/ipc'
import { Player, Recorder } from './mic'

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T
const buddy = $<HTMLDivElement>('buddy')
const label = $<HTMLDivElement>('label')
const hud = $<HTMLPreElement>('hud')
const bubble = $<HTMLDivElement>('bubble')
const bars = Array.from(document.querySelectorAll<HTMLElement>('.bars i'))
const trail = document.getElementById('trail') as unknown as SVGSVGElement
const trailPath = document.getElementById('trail-path') as unknown as SVGPathElement
const target = $<HTMLDivElement>('target')
const targetLabel = $<HTMLSpanElement>('target-label')

let config: OverlayConfig = {
  followCursor: true,
  showCaptions: true,
  hotkeyLabel: 'Ctrl+Alt+Space',
  hud: false
}
/** Where the buddy lives when idle: the cursor tip, or a fixed spot if not following. */
let home = { x: 0, y: 0 }
let pos = { x: 0, y: 0 }
let pointing = false
let bubbleTimer: number | undefined
let dimTimer: number | undefined
let pointTimers: number[] = []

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

window.openrobin.onBuddyMove((m) => {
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

window.openrobin.onPttState(() => wake())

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
  $('hotkey').textContent = c.hotkeyLabel
  document.body.classList.toggle('hud-on', c.hud)
  const h = homePos()
  if (!pointing && !c.followCursor) place(h.x, h.y)
})

// ---- microphone + audio ----

const recorder = new Recorder((rms) => {
  // Map RMS (speech is roughly 0.02-0.3) to 5 bars with a little per-bar variation.
  const level = Math.min(1, rms * 6)
  bars.forEach((b, i) => {
    const k = 0.45 + 0.55 * Math.sin((i + 1) * 1.7 + performance.now() / 90) ** 2
    b.style.height = `${3 + Math.round(11 * level * k)}px`
  })
})
const player = new Player()

window.openrobin.onMic(({ cmd }) => {
  if (cmd === 'start') recorder.start()
  else if (cmd === 'cancel') recorder.cancel()
  else void recorder.stop().then((r) => window.openrobin.sendMicResult(r))
})

window.openrobin.onPlay((mp3) => {
  player
    .play(mp3)
    .then(() => window.openrobin.sendPlayEnded())
    .catch((e: Error) => window.openrobin.sendPlayEnded(e.message))
})
window.openrobin.onStopAudio(() => {
  player.stop()
  window.openrobin.sendPlayEnded()
})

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

window.openrobin.onBubble((b: BubbleMessage | null) => {
  window.clearTimeout(bubbleTimer)
  if (!b || (b.kind === 'answer' && !config.showCaptions)) return hideBubble()
  bubble.textContent = b.text
  bubble.classList.toggle('error', b.kind === 'error')
  bubble.classList.add('show')
  placeBubble()
  wake()
  if (!b.sticky) bubbleTimer = window.setTimeout(hideBubble, b.ttlMs ?? 6000)
})

// ---- pointing: fly to the spot, ring it, fly back ----

const later = (fn: () => void, ms: number): void => {
  pointTimers.push(window.setTimeout(fn, ms))
}

function clearPointing(): void {
  pointTimers.forEach((t) => window.clearTimeout(t))
  pointTimers = []
  target.classList.remove('show')
  trail.classList.remove('show')
}

function endPointing(): void {
  clearPointing()
  buddy.classList.remove('flying')
  pointing = false
  document.body.classList.remove('pointing', 'mirror')
  const h = homePos()
  place(h.x, h.y)
}

window.openrobin.onPoint((p: PointMessage | null) => {
  if (!p) return endPointing()
  clearPointing()
  wake()
  pointing = true
  document.body.classList.add('pointing')
  document.body.classList.toggle('mirror', p.x + 8 > pos.x)
  const FLY_MS = 800
  // Park the bird just below-right of the target so the beak points at the ring.
  const ax = Math.max(0, Math.min(p.x + 8, window.innerWidth - BIRD_OFFSET - BIRD - 8))
  const ay = Math.max(0, Math.min(p.y + 8, window.innerHeight - BIRD_OFFSET - BIRD - 8))
  const from = { x: pos.x + BIRD_OFFSET + BIRD / 2, y: pos.y + BIRD_OFFSET + BIRD / 2 }
  const to = { x: ax + BIRD_OFFSET + BIRD / 2, y: ay + BIRD_OFFSET + BIRD / 2 }
  trailPath.setAttribute('d', `M ${from.x} ${from.y} L ${to.x} ${to.y}`)
  trail.classList.add('show')
  buddy.classList.add('flying')
  place(ax, ay)
  target.style.transform = ''
  target.style.left = `${p.x}px`
  target.style.top = `${p.y}px`
  targetLabel.textContent = p.label ?? ''
  later(() => target.classList.add('show'), FLY_MS - 150)
  later(() => trail.classList.remove('show'), FLY_MS + 300)
  later(() => {
    target.classList.remove('show')
    const h = homePos()
    place(h.x, h.y) // flies back (the .flying transition is still on)
    later(endPointing, FLY_MS + 50)
  }, FLY_MS + p.holdMs)
})

wake()
