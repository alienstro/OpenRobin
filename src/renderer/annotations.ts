import type { Shape } from '../shared/annotations'
import type { AnnotationItem } from '../shared/ipc'

const NS = 'http://www.w3.org/2000/svg'
/** Time of the fade out, in ms. It must match `.ann.out` in overlay.css. */
const FADE_MS = 500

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
    const entry: Live = { g, label: null, item, timers: [] }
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
    const shape = entry.item.shape
    // Each shape is drawn twice: a wide light halo, then the pen stroke on top (overlay.css).
    const one = (halo: boolean): SVGElement => {
      const cls = halo ? 'halo' : 'main'
      switch (shape.kind) {
        case 'ring':
          return svg('circle', { cx: shape.x, cy: shape.y, r: 28, class: cls })
        case 'box':
          return svg('rect', {
            x: shape.x,
            y: shape.y,
            width: shape.w,
            height: shape.h,
            rx: 8,
            class: `${cls} box`
          })
        default:
          return svg('line', {
            x1: shape.x1,
            y1: shape.y1,
            x2: shape.x2,
            y2: shape.y2,
            class: cls,
            ...(shape.kind === 'arrow' && !halo ? { 'marker-end': 'url(#ann-head)' } : {})
          })
      }
    }
    entry.g.replaceChildren(one(true), one(false))
  }

  private placeLabel(entry: Live): void {
    const el = entry.label as HTMLElement
    const s = entry.item.shape
    // The label sits below a ring or a box, and at the tip of an arrow or the middle of a line.
    const at =
      s.kind === 'ring'
        ? { x: s.x, y: s.y + 28 + 8 }
        : s.kind === 'box'
          ? { x: s.x + s.w / 2, y: s.y + s.h + 8 }
          : s.kind === 'arrow'
            ? { x: s.x2, y: s.y2 + 12 }
            : { x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 + 8 }
    const w = el.offsetWidth
    const h = el.offsetHeight
    const x = Math.max(8, Math.min(at.x - w / 2, window.innerWidth - w - 8))
    // No room below: put the label above the shape.
    const below = at.y + h + 8 <= window.innerHeight
    const y = below ? at.y : Math.max(8, at.y - h - 80)
    el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`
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
