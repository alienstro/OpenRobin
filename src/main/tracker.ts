/**
 * The screen watcher. While a pinned shape or a walkthrough step is on the screen, it takes a
 * small screenshot about every 1.5 seconds. Pinned shapes follow their target (scroll, window
 * move) or fade out when the target is gone. A walkthrough step is done when the user clicked its
 * target. Wayland gives apps no click events, so the watcher infers the click (see ClickWatcher).
 * It runs only where a screenshot shows no prompt (see canWatchScreen).
 * Limits are in docs/pinned-annotations.md.
 */
import { app, screen } from 'electron'
import { join } from 'node:path'
import type { ScreenInfo, Shape } from '../shared/annotations'
import type { AnnotationItem } from '../shared/ipc'
import { changedShare, type Gray } from '../shared/locate'
import { anchorPoint, drawnMask, makePin, shiftShape, trackPin, type Pin } from '../shared/pins'
import { ClickWatcher } from '../shared/walkthrough'
import { canWatchScreen, captureFrames } from './capture'
import { getLastPointer } from './cursor'
import { log } from './log'
import { sendAnnotationDrops, sendAnnotationMoves } from './overlay'

const TICK_MS = 1500
const FIRST_TICK_MS = 900
/** A pinned shape stays this long at most. */
const PIN_MAX_MS = 45_000
/** The first frame after this delay is the "before" picture of a walkthrough step. */
const SETTLE_MS = 1200
/** The pointer counts as "on the target" this many overlay px around the target. */
const HIT_PAD = 60

interface Tracked {
  id: number
  displayId: number
  shape: Shape
  label: string | null
  pin: Pin | null
  /** Frame px per overlay px. */
  scale: number
  until: number | null
}

interface Step {
  id: number
  watcher: ClickWatcher
  baseline: Gray | null
  /** The shape of the step. It stays here after the pin dropped it. */
  target: Tracked | undefined
  gone: boolean
  shownAt: number
  onDone: () => void
}

const tracked = new Map<number, Tracked>()
let step: Step | null = null
let timer: NodeJS.Timeout | undefined
let busy = false

export const watcherAvailable = (): boolean => canWatchScreen()

function work(): boolean {
  return tracked.size > 0 || step !== null
}

function schedule(ms: number): void {
  clearTimeout(timer)
  if (!work()) return
  timer = setTimeout(() => void tick(), ms)
}

/**
 * Start to follow a shape. Returns true when the shape is pinned: the caller then draws it
 * with no fade timer, and the watcher removes it. Returns false when it cannot be followed
 * (a blank target, or no quiet screenshot): it fades as usual.
 * `force` keeps the shape also when it has no pin (a walkthrough step stays until it is done).
 */
export function track(
  item: AnnotationItem,
  screens: ScreenInfo[],
  frames: Map<number, Gray>,
  force = false
): boolean {
  if (!canWatchScreen()) return force
  const frame = frames.get(item.displayId)
  const info = screens.find((s) => s.displayId === item.displayId)
  if (!frame || !info) return force
  const scale = frame.width / info.display.width
  const pin = makePin(frame, item.shape, scale)
  if (!pin && !force) return false
  tracked.set(item.id, {
    id: item.id,
    displayId: item.displayId,
    shape: item.shape,
    label: item.label,
    pin,
    scale,
    until: force ? null : Date.now() + PIN_MAX_MS
  })
  schedule(FIRST_TICK_MS)
  return true
}

/** The ids of the shapes that the watcher follows. */
export const trackedIds = (): number[] => [...tracked.keys()]

/** The place of a followed shape now (it can differ from the place where it was drawn). */
export const currentShape = (id: number): Shape | undefined => tracked.get(id)?.shape

/** Stop to follow one shape (or all). The shape itself is not touched. */
export function untrack(id?: number): void {
  if (id === undefined) tracked.clear()
  else tracked.delete(id)
  if (!work()) clearTimeout(timer)
}

/** Watch for the click on a walkthrough target. `id` is the id of the step shape. */
export function watchStep(id: number, onDone: () => void): void {
  step = {
    id,
    watcher: new ClickWatcher(),
    target: tracked.get(id),
    gone: false,
    baseline: null,
    shownAt: Date.now(),
    onDone
  }
  schedule(FIRST_TICK_MS)
}

export function stopWatchingStep(): void {
  step = null
  if (!work()) clearTimeout(timer)
}

/** A real click event (X11, macOS). Done at once if the pointer is on the step target. */
export function noteClick(): void {
  const s = step
  if (!s?.target) return
  if (s.watcher.click(pointerInside(s.target))) done(s)
}

function done(s: Step): void {
  if (step !== s) return
  step = null
  s.onDone()
}

/** The pointer is near the shape, in overlay px of its display. */
function pointerInside(t: Tracked): boolean {
  const p = getLastPointer()
  const d = screen.getAllDisplays().find((x) => x.id === t.displayId)
  if (!p || !d) return false
  const x = p.x - d.bounds.x
  const y = p.y - d.bounds.y
  const a = anchorPoint(t.shape)
  const hw = a.w / 2 + HIT_PAD
  const hh = a.h / 2 + HIT_PAD
  return Math.abs(x - a.x) <= hw && Math.abs(y - a.y) <= hh
}

/** A mask of the overlay drawings for each frame: the shapes as they are drawn right now. */
function drawnMasks(frames: Map<number, Gray>): Map<number, Uint8Array> {
  const out = new Map<number, Uint8Array>()
  const pointer = getLastPointer()
  for (const [displayId, frame] of frames) {
    const d = screen.getAllDisplays().find((x) => x.id === displayId)
    if (!d) continue
    const scale = frame.width / d.bounds.width
    const drawn = [...tracked.values()]
      .filter((t) => t.displayId === displayId)
      .map((t) => ({ shape: t.shape, label: t.label }))
    // The robin: 56 px, below and right of the pointer. It also flies to a target.
    const robin = pointer
      ? [{ x: pointer.x - d.bounds.x + 16, y: pointer.y - d.bounds.y + 16, w: 80, h: 80 }]
      : []
    out.set(displayId, drawnMask(frame, drawn, scale, robin))
  }
  return out
}

/** For the log: the vertical move of the first pinned shape, in overlay px. */
const r0 = (moves: { id: number; shape: Shape }[]): string => {
  const m = moves[0]
  return m ? String(Math.round(anchorPoint(m.shape).y)) : ''
}

async function tick(): Promise<void> {
  if (busy || !work()) return
  busy = true
  const t0 = Date.now()
  try {
    const frames = await captureFrames(join(app.getPath('userData'), 'captures'), getLastPointer())
    const now = Date.now()
    const moves: { id: number; shape: Shape }[] = []
    const drops: number[] = []
    let stepMoved = false
    const masks = drawnMasks(frames)
    for (const t of [...tracked.values()]) {
      if (t.until !== null && now > t.until) {
        drops.push(t.id)
        tracked.delete(t.id)
        continue
      }
      const frame = frames.get(t.displayId)
      if (!frame || !t.pin) continue
      const r = trackPin(t.pin, frame, masks.get(t.displayId))
      t.pin = r.pin
      if (process.env['OPENROBIN_DEBUG_TRACKER'])
        log('tracker', 'pin', t.id, r.kind, r.score.toFixed(1))
      if (r.kind === 'moved') {
        t.shape = shiftShape(t.shape, r.dx / t.scale, r.dy / t.scale)
        moves.push({ id: t.id, shape: t.shape })
        if (step?.id === t.id) stepMoved = true
      } else if (r.kind === 'lost') {
        // A walkthrough marker stays in view for the user. The shapes that came with it go.
        if (step?.id === t.id) step.gone = true
        drops.push(t.id)
        tracked.delete(t.id)
      }
    }
    if (moves.length > 0) {
      sendAnnotationMoves(moves)
      log('tracker', 'moved', moves.length, `dy ${r0(moves)}`)
    }
    if (drops.length > 0) {
      sendAnnotationDrops(drops)
      log('tracker', 'dropped', drops.length)
    }
    const s = step
    if (s?.target) {
      const frame = frames.get(s.target.displayId) ?? [...frames.values()][0]
      if (frame && !s.baseline && now - s.shownAt >= SETTLE_MS) s.baseline = frame
      const changed =
        frame && s.baseline && s.baseline !== frame ? changedShare(s.baseline, frame) : 0
      // A scroll moves the whole picture: that is not a click. The new picture is the base.
      if (stepMoved && frame) s.baseline = frame
      const reacted = stepMoved ? 0 : changed
      const inside = pointerInside(s.target)
      if (s.watcher.sample({ pointerInside: inside, targetGone: s.gone, changed: reacted }, now)) {
        log('tracker', 'step looks done', changed.toFixed(3), s.gone ? 'target gone' : '')
        done(s)
      }
    }
  } catch (e) {
    log('tracker', 'frame failed:', (e as Error).message)
  } finally {
    busy = false
    if (process.env['OPENROBIN_DEBUG_TRACKER']) log('tracker', 'tick ms', Date.now() - t0)
    schedule(TICK_MS)
  }
}
