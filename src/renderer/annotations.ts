import type { Shape } from '../shared/annotations'
import type { AnnotationItem } from '../shared/ipc'
import { labelAnchor, markerPaths } from './marker'

const NS = 'http://www.w3.org/2000/svg'
/** Time of the fade out, in ms. It must match `.ann.out` in overlay.css. */
const FADE_MS = 500
/** Each next path of a shape starts to draw this much later, in ms (ADR 0014). */
const DRAW_STAGGER_MS = 150
const LABEL_GAP = 8

function svg<K extends keyof SVGElementTagNameMap>(
  name: K,
  attrs: Record<string, string | number>
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(NS, name)
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v))
  return el
}

interface Live {
  g: SVGGElement
  label: HTMLElement | null
  item: AnnotationItem
  timers: number[]
  /** The paths now drawn, so a move with the same paths only moves the group. */
  drawn: string
}

/** Draws rings, boxes, arrows and lines on one overlay. Each one fades after `holdMs`. */
export class Annotations {
  private readonly live = new Map<number, Live>()

  constructor(
    private readonly layer: SVGSVGElement,
    private readonly labels: HTMLElement
  ) {}

  add(item: AnnotationItem): void {
    // A new item with the same id replaces the old one (a walkthrough step shows again).
    this.remove(item.id)
    const g = svg('g', { class: `ann ann-${item.shape.kind}` })
    this.layer.append(g)
    const entry: Live = { g, label: null, item, timers: [], drawn: '' }
    this.draw(entry)
    if (item.label) {
      entry.label = document.createElement('span')
      entry.label.className = 'ann ann-label'
      entry.label.textContent = item.label
      this.labels.append(entry.label)
      this.placeLabel(entry)
    }
    // `holdMs: null` means that the app removes the shape: a pinned or walkthrough shape.
    if (item.holdMs !== null) {
      const out = window.setTimeout(() => this.fadeOut(entry), item.holdMs)
      const gone = window.setTimeout(() => this.remove(item.id), item.holdMs + FADE_MS + 50)
      entry.timers.push(out, gone)
    }
    this.live.set(item.id, entry)
  }

  /** Move a shape that is already drawn (a pinned shape follows its target). */
  update(id: number, shape: Shape): void {
    const entry = this.live.get(id)
    if (!entry) return
    entry.item = { ...entry.item, shape }
    this.draw(entry)
    if (entry.label) this.placeLabel(entry)
  }

  private fadeOut(entry: Live): void {
    entry.g.classList.add('out')
    entry.label?.classList.add('out')
  }

  /** Fade a shape that has no timer, then remove it. */
  drop(id: number): void {
    const entry = this.live.get(id)
    if (!entry) return
    this.fadeOut(entry)
    entry.timers.push(window.setTimeout(() => this.remove(id), FADE_MS + 50))
  }

  private draw(entry: Live): void {
    // The seed is the id, so a shape keeps its wobble when a pin moves it (ADR 0014).
    const { tx, ty, paths } = markerPaths(entry.item.shape, entry.item.id)
    entry.g.setAttribute('transform', `translate(${tx} ${ty})`)
    const key = paths.join('|')
    if (key === entry.drawn) return
    // Only the first draw animates. A pin that changes the size redraws at once.
    const first = entry.drawn === ''
    entry.drawn = key
    const make = (cls: string): SVGPathElement[] =>
      paths.map((d, i) =>
        svg('path', {
          d,
          class: cls,
          pathLength: 1,
          style: first ? `animation-delay: ${i * DRAW_STAGGER_MS}ms` : 'animation: none'
        })
      )
    // The paper halo goes under all the pen strokes (overlay.css).
    entry.g.replaceChildren(...make('halo'), ...make('main'))
  }

  private placeLabel(entry: Live): void {
    const el = entry.label as HTMLElement
    const a = labelAnchor(entry.item.shape)
    const w = el.offsetWidth
    const h = el.offsetHeight
    let x = a.x - w / 2
    let y = a.y
    if (a.align !== 'center') {
      // At the tail of an arrow: the label sits beside the tail, away from the tip.
      x = a.align === 'end' ? a.x - w - LABEL_GAP : a.x + LABEL_GAP
      y = a.y - h / 2
    } else if (y + h + LABEL_GAP > window.innerHeight) {
      // No room below: put the label above the shape.
      y = a.y - h - 80
    }
    x = Math.max(LABEL_GAP, Math.min(x, window.innerWidth - w - LABEL_GAP))
    y = Math.max(LABEL_GAP, Math.min(y, window.innerHeight - h - LABEL_GAP))
    el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px) rotate(-2deg)`
  }

  remove(id: number): void {
    const a = this.live.get(id)
    if (!a) return
    a.timers.forEach((t) => window.clearTimeout(t))
    a.g.remove()
    a.label?.remove()
    this.live.delete(id)
  }

  clear(): void {
    for (const id of [...this.live.keys()]) this.remove(id)
  }
}
