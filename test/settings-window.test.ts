import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  currentSection,
  findSettings,
  markCurrent,
  showPage,
  SPY_LINE
} from '../src/renderer/settings-menu'
import { en } from '../src/shared/locales/en'
import { fil } from '../src/shared/locales/fil'
import { FALLBACK_MODELS, filterModels, suggestions } from '../src/shared/models'

// The Marker settings window: a side menu in three groups (issue 29, part of 27).
const html = readFileSync('src/renderer/settings.html', 'utf8')
const css = readFileSync('src/renderer/settings.css', 'utf8')
const tokens = readFileSync('src/renderer/tokens.css', 'utf8')
const menu = /<nav\s+class="menu"[\s\S]*?<\/nav>/.exec(html)?.[0] ?? ''
const rule = (selector: string): string =>
  new RegExp(`(^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*{([^}]*)}`).exec(
    css
  )?.[2] ?? ''
const HIGHLIGHTER = 'var(--highlighter-mark)'

describe('settings side menu', () => {
  it('has the three groups with their links in order', () => {
    const groups = [...menu.matchAll(/data-i18n="(settings\.group[A-Za-z]+)"/g)].map((m) => m[1])
    expect(groups).toEqual([
      'settings.groupBasics',
      'settings.groupYouAndApp',
      'settings.groupAgent'
    ])
    const links = [...menu.matchAll(/<a href="#([a-z-]+)"/g)].map((m) => m[1])
    expect(links).toEqual([
      'h-key',
      'h-models',
      'h-talk',
      'h-type',
      'h-memory',
      'h-language',
      'h-updates',
      'h-jobs',
      'h-routines',
      'h-browser',
      'h-apps',
      'h-tour'
    ])
  })

  it('each link scrolls to the heading of a section of the page', () => {
    for (const m of menu.matchAll(/<a href="#([a-z-]+)"/g)) {
      expect(html, m[1]).toMatch(new RegExp(`<section[^>]*>\\s*<h2 id="${m[1]}"`))
    }
  })

  it('the Memory link scrolls to the Memory section', () => {
    expect(menu).toMatch(/<a href="#h-memory"[^>]*>\s*<span data-i18n="settings\.memory">/)
  })

  it('shows the robin note in Kalam at the bottom of the menu', () => {
    expect(menu).toMatch(/<p class="note" data-i18n="settings\.robinNote">[^<]*<\/p>\s*<\/nav>/)
    expect(rule('.note')).toContain('var(--font-note)')
    expect(rule('.note')).toContain('rotate(-2deg)')
    // Kalam is only the voice of the robin (ADR 0006).
    expect(css.match(/var\(--font-note\)/g)).toHaveLength(1)
  })

  it('marks the current link with the highlighter', () => {
    expect(rule(".menu a[aria-current='true'] span")).toContain(HIGHLIGHTER)
    expect(rule(".menu a[aria-current='true']")).toContain('font-weight: 700')
  })
})

describe('current section of the menu', () => {
  it('is the first section before any section reaches the line', () => {
    expect(currentSection([100, 400, 900], SPY_LINE)).toBe(0)
  })

  it('moves to the last section whose top passed the line', () => {
    expect(currentSection([-500, -26, 300], SPY_LINE)).toBe(1)
    expect(currentSection([-900, -400, 0], SPY_LINE)).toBe(2)
  })

  it('sets aria-current="true" on one link only', () => {
    const links = [0, 1, 2].map(() => {
      const attrs = new Map<string, string>([['aria-current', 'true']])
      return {
        attrs,
        setAttribute: (k: string, v: string) => void attrs.set(k, v),
        removeAttribute: (k: string) => void attrs.delete(k)
      }
    })
    markCurrent(links, 1)
    expect(links.map((l) => l.attrs.get('aria-current'))).toEqual([undefined, 'true', undefined])
  })
})

describe('settings window look', () => {
  it('writes no raw colour in settings.css', () => {
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i)
  })

  it('has the light pen-blue and the list shadow tokens', () => {
    expect(tokens).toMatch(/--pen-tint:\s*#eef2f8;/)
    expect(tokens).toMatch(/--shadow-list:\s*0 12px 28px rgb\(23 32 43 \/ 18%\);/)
    expect(tokens.replace(/\s+/g, ' ')).toContain(
      '--highlighter-mark: linear-gradient( transparent 55%, var(--highlighter) 55%, var(--highlighter) 90%, transparent 90% );'
    )
  })

  it('draws the open model list with a 2px pen-blue border, 6px under the field', () => {
    const list = rule('.combo ul')
    expect(list).toContain('border: 2px solid var(--pen)')
    expect(list).toContain('border-radius: var(--radius)')
    expect(list).toContain('box-shadow: var(--shadow-list)')
    expect(list).toContain('top: calc(100% + 6px)')
  })

  it('marks the current model with the highlighter and the active option with pen tint', () => {
    expect(rule(".combo li[aria-selected='true'] .name")).toContain(HIGHLIGHTER)
    expect(rule('.combo li.active')).toContain('var(--pen-tint)')
  })

  it('draws the Recommended tag as a pen-blue outline pill', () => {
    const badge = rule('.combo .badge')
    expect(badge).toContain('border: 1px solid var(--pen)')
    expect(badge).toContain('background: transparent')
  })

  it('keeps the side-menu layout off the tour, which also loads settings.css', () => {
    expect(html).toContain('<body class="settings">')
    expect(rule('body.settings')).toContain('grid-template-columns: 240px')
    expect(css).not.toMatch(/(^|\n)(main|section \+ section)\s*{/)
    // :where() keeps the old specificity, so a plain rule in onboarding.css still wins (#30).
    expect(rule('main:where(.tour)')).toContain('max-width: 560px')
    expect(rule(':where(.tour) .card')).toContain('background: var(--panel)')
    expect(rule(':where(.tour) ~ .foot')).toContain('position: fixed')
  })

  it('draws each checkbox in pen blue, the trust checkbox of an app too', () => {
    expect(css).toMatch(
      /\ninput\[type='checkbox'\],\s*input\[type='radio'\]\s*{\s*accent-color: var\(--pen\);/
    )
    expect(rule('#apps .trust')).toContain('font-weight: 400')
  })

  it('opens the settings window wide enough for the side menu', () => {
    const main = readFileSync('src/main/settings-window.ts', 'utf8')
    expect(Number(/minWidth: (\d+)/.exec(main)?.[1])).toBeGreaterThanOrEqual(760)
  })
})

describe('settings messages', () => {
  it('has the group labels and the robin note in English and Filipino', () => {
    for (const k of [
      'settings.groupBasics',
      'settings.groupYouAndApp',
      'settings.groupAgent',
      'settings.robinNote'
    ] as const) {
      expect(en[k], k).toBeTruthy()
      expect((fil as Record<string, string>)[k], k).toBeTruthy()
    }
    expect(en['settings.robinNote']).toBe('I need the key first. The rest has good defaults.')
  })
})

describe('model list of the settings window', () => {
  it('suggests a first model to tag as Recommended', () => {
    expect(suggestions('chat', null)[0]?.id).toBe('anthropic/claude-sonnet-5.5')
  })

  it('finds Claude Haiku 5.5 for "haiku"', () => {
    expect(filterModels('haiku', FALLBACK_MODELS.chat)[0]?.id).toBe('anthropic/claude-haiku-5.5')
  })
})

// Issue #60: a key recorder for push-to-talk and the ask box.
describe('the key recorder controls', () => {
  it('has Change and Reset to default for both shortcuts, with their texts', () => {
    for (const w of ['ptt', 'ask']) {
      expect(html).toMatch(new RegExp(`id="${w}-change"[^>]*data-i18n="keys.change"`))
      expect(html).toMatch(new RegExp(`id="${w}-reset"[^>]*data-i18n="keys.reset"`))
      expect(html).toContain(`id="${w}-keys-status"`)
    }
    expect(en['keys.change']).toBe('Change')
    expect(fil['keys.reset']).toBeTruthy()
  })

  it('keeps the double-tap triggers next to "Custom keys"', () => {
    const values = [...html.matchAll(/<option value="(double-\w+|custom|off)"/g)].map((m) => m[1])
    expect(values).toEqual(['double-ctrl', 'double-alt', 'double-shift', 'custom', 'off'])
  })
})

describe('pages of the compact window', () => {
  const pages = (): { id: string; hidden: boolean }[] =>
    ['models', 'voice', 'screen'].map((id) => ({ id, hidden: false }))

  it('shows one page and hides the others', () => {
    const all = pages()
    expect(showPage(all, 'voice')).toBe(1)
    expect(all.map((p) => p.hidden)).toEqual([true, false, true])
  })

  it('shows the first page for an unknown id', () => {
    const all = pages()
    expect(showPage(all, 'nope')).toBe(0)
    expect(all.map((p) => p.hidden)).toEqual([false, true, true])
  })
})

describe('search of the settings', () => {
  const rows = [
    { label: 'Microphone', page: 'Permissions', words: 'audio record' },
    { label: 'Talk key', page: 'Voice', words: 'shortcut hotkey' },
    { label: 'Screen capture', page: 'Permissions', words: 'screenshot' }
  ]
  const labels = (query: string): string[] => findSettings(rows, query).map((r) => r.label)

  it('finds a setting by label, page name and related word', () => {
    expect(labels('talk')).toEqual(['Talk key'])
    expect(labels('permissions')).toEqual(['Microphone', 'Screen capture'])
    expect(labels('hotkey')).toEqual(['Talk key'])
  })

  it('ignores case and outer spaces', () => {
    expect(labels('  MICRO  ')).toEqual(['Microphone'])
  })

  it('finds nothing for spaces only', () => {
    expect(labels('   ')).toEqual([])
  })
})
