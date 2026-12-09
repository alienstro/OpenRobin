import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// The Marker look of the overlay: the answer box, the hint and the pen marks (issue 32).
const css = readFileSync('src/renderer/overlay.css', 'utf8')
const tokens = readFileSync('src/renderer/tokens.css', 'utf8')

/** The declarations of the rule whose selector list is exactly `selector`. */
function rule(selector: string): string {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')
  const m = new RegExp(`(?:^|[}/])\\s*${esc}\\s*{([^}]*)}`).exec(css)
  if (!m) throw new Error(`no rule for ${selector}`)
  return m[1] as string
}
const has = (selector: string, decl: string): void => {
  expect(rule(selector).replace(/\s+/g, ' '), selector).toContain(decl)
}

function token(name: string): string {
  const m = new RegExp(`${name}:\\s*(#[0-9a-f]{6})`, 'i').exec(tokens)
  if (!m) throw new Error(`no token ${name}`)
  return m[1] as string
}
/** WCAG 2 contrast ratio of two #rrggbb colours. */
function contrast(a: string, b: string): number {
  const lum = (hex: string): number => {
    const [r, g, bl] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * (r as number) + 0.7152 * (g as number) + 0.0722 * (bl as number)
  }
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x)
  return ((hi as number) + 0.05) / ((lo as number) + 0.05)
}

describe('overlay answer box', () => {
  it('is an opaque paper box with ink text at 17px', () => {
    has('.bubble', 'background: var(--paper);')
    has('.bubble', 'color: var(--ink);')
    has('.bubble', 'border-radius: var(--radius);')
    has('.bubble', 'padding: 16px 18px;')
    has('.bubble', 'font-size: var(--text-answer);')
    has('.bubble', 'line-height: 1.5;')
    has('.bubble', 'box-shadow: var(--lift);')
    has(':root', '--lift: 0 10px 26px color-mix(in srgb, var(--ink) 16%, transparent);')
    expect(tokens).toMatch(/--text-answer:\s*17px;/)
  })

  it('keeps a contrast of 4.5:1 or more for the answer and the error text', () => {
    expect(contrast(token('--ink'), token('--paper'))).toBeGreaterThanOrEqual(4.5)
    expect(contrast(token('--danger'), token('--paper'))).toBeGreaterThanOrEqual(4.5)
  })

  it('shows the error state in the danger colour', () => {
    has('.bubble.error', 'color: var(--danger);')
  })

  it('stays click-through', () => {
    has('.bubble', 'pointer-events: none;')
  })
})

describe('overlay hint', () => {
  it('shows the hotkey in the kbd style', () => {
    has('.hint kbd', 'font-size: var(--text-body);')
    has('.hint kbd', 'font-weight: 700;')
    has('.hint kbd', 'border: 1px solid var(--field-border);')
    has('.hint kbd', 'border-bottom-width: 3px;')
    has('.hint kbd', 'border-radius: var(--radius);')
    has('.hint kbd', 'background: var(--paper);')
    has('.hint kbd', 'color: var(--ink);')
  })
})

describe('overlay pen marks', () => {
  it('draws each mark with a 4px pen-blue stroke, round caps and round joins', () => {
    has('.ann-layer .main', 'stroke: var(--pen);')
    has('.ann-layer .main', 'stroke-width: 4;')
    has('.ann-layer .halo, .ann-layer .main', 'stroke-linecap: round;')
    has('.ann-layer .halo, .ann-layer .main', 'stroke-linejoin: round;')
    // No mark kind sets its own stroke width.
    expect(css).not.toMatch(/\.ann-(ring|box|arrow|line)[^{]*{[^}]*stroke-width/)
  })

  it('dashes only the box (10 8)', () => {
    has('.ann-layer .box', 'stroke-dasharray: 10 8;')
    const ann = css.slice(css.indexOf('.ann-layer {'), css.indexOf('.ann-labels {'))
    // The box halo has its own dashes, so its round caps do not close the gaps.
    expect(ann.match(/stroke-dasharray/g)).toHaveLength(2)
    has('.ann-layer .box.halo', 'stroke-linecap: butt;')
    has('.ann-layer .box.halo', 'stroke-dasharray: 14 4;')
  })

  it('keeps the light halo under each mark', () => {
    has('.ann-layer .halo', 'stroke: var(--paper);')
  })

  it('uses no raw colour in the restyled rules', () => {
    const raw = /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i
    for (const s of [
      '.bubble',
      '.bubble.error',
      '.hint',
      '.hint kbd',
      '.ann-layer .halo',
      '.ann-layer .main',
      '.ann-layer .box.main'
    ]) {
      expect(rule(s), s).not.toMatch(raw)
    }
  })
})

describe('overlay error state', () => {
  it('gives the "I didn\'t catch that" bubble the error class', () => {
    // The main process sends this text as 'info' (src/main/loop.ts), so the overlay marks it.
    const src = readFileSync('src/renderer/overlay.ts', 'utf8')
    expect(src).toContain(
      "bubble.classList.toggle('error', b.kind === 'error' || b.text === t('loop.noSpeech'))"
    )
  })
})
