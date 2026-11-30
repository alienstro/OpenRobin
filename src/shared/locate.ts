/**
 * Finds a small piece of an earlier screenshot in a new screenshot. Pinned annotations and
 * walkthrough steps use it to follow a target that scrolled or moved.
 * The images are grayscale frames at the native size of the screen: a scroll of whole pixels then
 * gives an exact copy, and a resize would blur it.
 * The match ignores the worst part of the pixels, because our own drawings (ring, label, robin)
 * can cover a part of the target in the new frame.
 * This file has no Electron imports, so the unit tests can run it.
 */

export interface Gray {
  width: number
  height: number
  data: Uint8Array
}

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export interface Match {
  /** Top-left corner of the template in the frame. */
  x: number
  y: number
  /** Mean difference of the best pixels, 0 (same) to 255. A low score is a good match. */
  score: number
}

/** A match with a worse score than this is not the same target. */
export const MATCH_MAX = 12
/** A template with less detail than this cannot be found again (a blank area). */
export const MIN_TEXTURE = 7

/** Share of the pixels that must agree. The rest can be hidden behind our own drawings. */
const KEEP = 0.7
/** At least this share of the compared pixels must be free of our own drawings. */
const MIN_VISIBLE = 0.4
const MAX_SAMPLES = 300
/** The first search looks this far from the old place (3 lines of text). */
const LOCAL_RADIUS = 48
/** The wide search tests every third pixel, then refines. */
const COARSE_STEP = 3
/** The wide search reaches this far from the old place (physical px). It keeps a tick cheap. */
const WIDE_RADIUS = 320
/** Scores this close count as the same. */
const TIE = 0.5
const BINS = 64

/** Convert a BGRA bitmap (the Electron bitmap order) to gray. */
export function bgraToGray(bgra: Uint8Array, width: number, height: number): Gray {
  const data = new Uint8Array(width * height)
  for (let i = 0, p = 0; i < data.length; i++, p += 4) {
    data[i] =
      ((bgra[p + 2] as number) * 77 + (bgra[p + 1] as number) * 150 + (bgra[p] as number) * 29) >> 8
  }
  return { width, height, data }
}

/** Cut a rectangle out of a frame. The rectangle is moved to stay inside the frame. */
export function cropGray(g: Gray, r: Rect): Gray {
  const w = Math.max(1, Math.min(Math.round(r.w), g.width))
  const h = Math.max(1, Math.min(Math.round(r.h), g.height))
  const x0 = Math.max(0, Math.min(Math.round(r.x), g.width - w))
  const y0 = Math.max(0, Math.min(Math.round(r.y), g.height - h))
  const data = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) {
    const from = (y0 + y) * g.width + x0
    data.set(g.data.subarray(from, from + w), y * w)
  }
  return { width: w, height: h, data }
}

/** Where `cropGray` really cut: the same clamp, so the caller can know the real corner. */
export function clampRect(g: Pick<Gray, 'width' | 'height'>, r: Rect): Rect {
  const w = Math.max(1, Math.min(Math.round(r.w), g.width))
  const h = Math.max(1, Math.min(Math.round(r.h), g.height))
  return {
    x: Math.max(0, Math.min(Math.round(r.x), g.width - w)),
    y: Math.max(0, Math.min(Math.round(r.y), g.height - h)),
    w,
    h
  }
}

/** Mean absolute deviation of the pixels: how much detail the template has. */
export function textureOf(g: Gray): number {
  if (g.data.length === 0) return 0
  let sum = 0
  for (const v of g.data) sum += v
  const mean = sum / g.data.length
  let dev = 0
  for (const v of g.data) dev += Math.abs(v - mean)
  return dev / g.data.length
}

/** A pixel is "ink" when it differs this much from the background of the template. */
const INK_DELTA = 24
/** A template with fewer ink pixels than this is compared on an even grid. */
const MIN_INK = 12

/**
 * Which pixels of the template we compare. Text and icons sit on a flat background, and the
 * background agrees at every offset, so it cannot tell the places apart. We compare the "ink"
 * pixels (the ones that differ from the most common value), spread evenly, at most MAX_SAMPLES.
 */
function samplesOf(t: Gray): { index: Int32Array; tv: Uint8Array } {
  const hist = new Uint32Array(256)
  for (const v of t.data) hist[v] = (hist[v] as number) + 1
  let background = 0
  for (let v = 1; v < 256; v++)
    if ((hist[v] as number) > (hist[background] as number)) background = v
  const ink: number[] = []
  for (let i = 0; i < t.data.length; i++) {
    if (Math.abs((t.data[i] as number) - background) >= INK_DELTA) ink.push(i)
  }
  const pool = ink.length >= MIN_INK ? ink : Array.from(t.data.keys())
  const count = Math.min(MAX_SAMPLES, pool.length)
  const index = new Int32Array(count)
  for (let k = 0; k < count; k++) index[k] = pool[Math.floor((k * pool.length) / count)] as number
  return { index, tv: Uint8Array.from(index, (i) => t.data[i] as number) }
}

/** Trimmed difference of the template at one position of the frame. */
function scoreAt(
  frame: Gray,
  t: Gray,
  s: { index: Int32Array; tv: Uint8Array },
  px: number,
  py: number,
  counts: Uint16Array,
  sums: Uint32Array,
  mask?: Uint8Array
): number {
  counts.fill(0)
  sums.fill(0)
  const n = s.index.length
  let used = 0
  for (let k = 0; k < n; k++) {
    const i = s.index[k] as number
    const tx = i % t.width
    const ty = (i - tx) / t.width
    const at = (py + ty) * frame.width + px + tx
    if (mask?.[at]) continue
    used++
    const d = Math.abs((frame.data[at] as number) - (s.tv[k] as number))
    const b = d >> 2
    counts[b] = (counts[b] as number) + 1
    sums[b] = (sums[b] as number) + d
  }
  // Too little is left to judge: the drawings cover the target.
  if (used < n * MIN_VISIBLE) return Infinity
  let need = Math.max(1, Math.round(used * KEEP))
  const total = need
  let acc = 0
  for (let b = 0; b < BINS && need > 0; b++) {
    const c = counts[b] as number
    if (c === 0) continue
    if (c <= need) {
      acc += sums[b] as number
      need -= c
    } else {
      acc += ((sums[b] as number) / c) * need
      need = 0
    }
  }
  return acc / total
}

export interface LocateOptions {
  /** Where the template was before: the search starts there. */
  near?: { x: number; y: number }
  /** Half size of the first search window, in frame pixels. */
  radius?: number
  /**
   * One byte for each pixel of the frame: 1 = our own drawing covers it (a ring, a label, the
   * robin), so the match skips it. The drawings sit at fixed places of the screen while the
   * content scrolls under them, so the mask belongs to the frame and not to the template.
   */
  frameMask?: Uint8Array
}

/**
 * Find the template in the frame. The search looks near the old place first, because most
 * targets did not move. If that fails, it looks at the whole frame.
 * Returns the best match even if it is bad: the caller compares `score` with MATCH_MAX.
 */
export function locate(frame: Gray, template: Gray, opts: LocateOptions = {}): Match | null {
  if (template.width > frame.width || template.height > frame.height) return null
  const s = samplesOf(template)
  const counts = new Uint16Array(BINS)
  const sums = new Uint32Array(BINS)
  const maxX = frame.width - template.width
  const maxY = frame.height - template.height
  let best: Match | null = null
  // A repeating pattern (a grid of buttons, a list) matches at many places with the same score.
  // The match nearest to the old place wins such a tie.
  let bestDist = Infinity
  const consider = (x: number, y: number): void => {
    const score = scoreAt(frame, template, s, x, y, counts, sums, opts.frameMask)
    const dist = opts.near ? Math.hypot(x - opts.near.x, y - opts.near.y) : 0
    const b = best as Match | null
    if (!b || score < b.score - TIE || (score <= b.score + TIE && dist < bestDist)) {
      best = { x, y, score }
      bestDist = dist
    }
  }
  const window = (cx: number, cy: number, r: number, step: number): void => {
    for (let y = Math.max(0, cy - r); y <= Math.min(maxY, cy + r); y += step) {
      for (let x = Math.max(0, cx - r); x <= Math.min(maxX, cx + r); x += step) consider(x, y)
    }
  }
  if (opts.near) {
    const cx = Math.round(opts.near.x)
    const cy = Math.round(opts.near.y)
    window(cx, cy, opts.radius ?? LOCAL_RADIUS, 1)
    if (best && (best as Match).score <= MATCH_MAX) return best
  }
  // A wider window (the whole frame when there is no old place), then refine around the best spot.
  if (opts.near) window(Math.round(opts.near.x), Math.round(opts.near.y), WIDE_RADIUS, COARSE_STEP)
  else window(0, 0, Math.max(frame.width, frame.height), COARSE_STEP)
  const coarse = best as Match | null
  if (coarse) window(coarse.x, coarse.y, COARSE_STEP, 1)
  return best
}

/**
 * Share of the pixels that differ by more than `threshold` between two frames of the same
 * size. Frames of another size give 1. The robin and the label of the overlay change a few
 * pixels only, so a small share is noise.
 */
export function changedShare(a: Gray, b: Gray, threshold = 40, step = 2): number {
  if (a.width !== b.width || a.height !== b.height) return 1
  let changed = 0
  let seen = 0
  for (let y = 0; y < a.height; y += step) {
    for (let x = 0; x < a.width; x += step) {
      const i = y * a.width + x
      seen++
      if (Math.abs((a.data[i] as number) - (b.data[i] as number)) > threshold) changed++
    }
  }
  return seen === 0 ? 0 : changed / seen
}
