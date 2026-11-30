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

/** Draws rings, boxes, arrows and lines on one overlay. Each one fades after `holdMs`. */
export class Annotations {
  private readonly live = new Map<number, { els: Element[]; timers: number[] }>()

  constructor(
    private readonly layer: SVGSVGElement,
    private readonly labels: HTMLElement
  ) {}

  add(item: AnnotationItem): void {
    const shape = item.shape
    // Each shape is drawn twice: a wide white halo, then the orange stroke on top.
    const draw = (halo: boolean): SVGElement => {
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
    const g = svg('g', { class: `ann ann-${shape.kind}` })
    g.append(draw(true), draw(false))
    this.layer.append(g)
    const els: Element[] = [g]
    if (item.label) els.push(this.label(item))
    const out = window.setTimeout(() => els.forEach((e) => e.classList.add('out')), item.holdMs)
    const gone = window.setTimeout(() => this.remove(item.id), item.holdMs + FADE_MS + 50)
    this.live.set(item.id, { els, timers: [out, gone] })
  }

  private label(item: AnnotationItem): HTMLElement {
    const s = item.shape
    // The label sits below a ring or a box, and at the tip of an arrow or the middle of a line.
    const at =
      s.kind === 'ring'
        ? { x: s.x, y: s.y + 28 + 8 }
        : s.kind === 'box'
          ? { x: s.x + s.w / 2, y: s.y + s.h + 8 }
          : s.kind === 'arrow'
            ? { x: s.x2, y: s.y2 + 12 }
            : { x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 + 8 }
    const el = document.createElement('span')
    el.className = 'ann ann-label'
    el.textContent = item.label
    this.labels.append(el)
    const w = el.offsetWidth
    const h = el.offsetHeight
    const x = Math.max(8, Math.min(at.x - w / 2, window.innerWidth - w - 8))
    // No room below: put the label above the shape.
    const below = at.y + h + 8 <= window.innerHeight
    const y = below ? at.y : Math.max(8, at.y - h - 80)
    el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`
    return el
  }

  private remove(id: number): void {
    const a = this.live.get(id)
    if (!a) return
    a.timers.forEach((t) => window.clearTimeout(t))
    a.els.forEach((e) => e.remove())
    this.live.delete(id)
  }

  clear(): void {
    for (const id of [...this.live.keys()]) this.remove(id)
  }
}
