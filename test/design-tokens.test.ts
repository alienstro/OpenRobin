import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// One shared file of design values, and fonts that ship with the app (ADR 0006, issue 28).
const DIR = 'src/renderer'
const read = (f: string): string => readFileSync(join(DIR, f), 'utf8')
const pages = readdirSync(DIR).filter((f) => f.endsWith('.html'))
const sheets = readdirSync(DIR).filter((f) => f.endsWith('.css'))
const windowSheets = sheets.filter((f) => f !== 'tokens.css')
const declared = (css: string): string[] =>
  [...css.matchAll(/^\s*(--[a-z0-9-]+)\s*:/gm)].map((m) => m[1])

describe('shared design values', () => {
  it('has the five windows', () => {
    expect(pages.sort()).toEqual([
      'index.html',
      'jobs.html',
      'onboarding.html',
      'panel.html',
      'settings.html'
    ])
  })

  it('each window links tokens.css before its own CSS', () => {
    for (const f of pages) {
      const links = [...read(f).matchAll(/<link rel="stylesheet" href="\.\/([^"]+)"/g)].map(
        (m) => m[1]
      )
      expect(links[0], f).toBe('tokens.css')
      expect(links.length, f).toBeGreaterThan(1)
    }
  })

  it('tokens.css holds the Marker values', () => {
    const css = read('tokens.css').toLowerCase()
    for (const v of [
      '--paper: #ffffff',
      '--desk: #cfd8e3',
      '--ink: #17202b',
      '--muted: #4a5563',
      '--pen: #1d3f8f',
      '--highlighter: #ffe45c',
      '--rule: #dfe5ec',
      '--panel: #f2f5f9',
      '--field-border: #b7c2cf',
      '--ok: #1f6b3d',
      '--danger: #a3302a',
      '--radius: 6px'
    ]) {
      expect(css, v).toContain(v)
    }
  })

  it('no window CSS declares a shared value again', () => {
    const shared = declared(read('tokens.css'))
    for (const f of windowSheets) {
      expect(
        declared(read(f)).filter((v) => shared.includes(v)),
        f
      ).toEqual([])
    }
  })

  it('no window HTML holds the old accent', () => {
    for (const f of pages) expect(read(f).toLowerCase(), f).not.toContain('#f26b3a')
  })

  it('no renderer CSS holds the old accent or the old fonts', () => {
    for (const f of sheets) {
      const css = read(f).toLowerCase()
      expect(css, f).not.toContain('#f26b3a')
      expect(css, f).not.toMatch(/242\s+107\s+58/)
      expect(css, f).not.toContain('space grotesk')
      expect(css, f).not.toMatch(/\binter\b/)
      expect(css, f).not.toContain('color-scheme: dark')
    }
  })
})

describe('bundled fonts', () => {
  const css = read('tokens.css')
  const faces = [...css.matchAll(/@font-face\s*{([^}]*)}/g)].map((m) => m[1])

  it('has Atkinson Hyperlegible and Kalam at 400 and 700', () => {
    const got = faces.map(
      (f) => `${/font-family:\s*'([^']+)'/.exec(f)?.[1]} ${/font-weight:\s*(\d+)/.exec(f)?.[1]}`
    )
    for (const want of [
      'Atkinson Hyperlegible 400',
      'Atkinson Hyperlegible 700',
      'Kalam 400',
      'Kalam 700'
    ]) {
      expect(got, want).toContain(want)
    }
  })

  it('each face loads a local woff2 file that exists, with a unicode-range', () => {
    for (const f of faces) {
      const urls = [...f.matchAll(/url\(['"]?([^'")]+)['"]?\)/g)].map((m) => m[1])
      expect(urls.length).toBe(1)
      expect(urls[0]).toMatch(/^\.\/assets\/fonts\/[a-z0-9-]+\.woff2$/)
      expect(existsSync(join(DIR, urls[0])), urls[0]).toBe(true)
      expect(f).toMatch(/unicode-range:/)
    }
  })

  it('ships the OFL licence of each font', () => {
    for (const f of ['OFL-atkinson-hyperlegible.txt', 'OFL-kalam.txt']) {
      expect(read(`assets/fonts/${f}`)).toContain('SIL OPEN FONT LICENSE')
    }
  })

  it('no renderer CSS loads anything from the network', () => {
    for (const f of sheets) {
      expect(read(f), f).not.toMatch(/https?:|@import|data:/i)
    }
  })

  it('the CSP of each window allows only local fonts', () => {
    for (const f of pages) {
      const csp = /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/.exec(read(f))?.[1]
      expect(csp, f).toMatch(/default-src 'self'/)
      expect(csp, f).not.toMatch(/https?:|\*|font-src(?! 'self';)/)
    }
  })
})

describe('transparent windows', () => {
  it('the overlay and the panel keep a transparent body', () => {
    for (const f of ['overlay.css', 'panel.css']) {
      const base = /html,\s*body\s*{([^}]*)}/.exec(read(f))?.[1]
      expect(base, f).toMatch(/background:\s*transparent/)
    }
  })
})
