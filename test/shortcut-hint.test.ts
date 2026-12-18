import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, normalizeSettings } from '../src/shared/settings'
import { en } from '../src/shared/locales/en'
import { fil } from '../src/shared/locales/fil'

// The idle shortcut reminder at the bottom right of the screen can be turned off (issue 67).
const read = (f: string): string => readFileSync(f, 'utf8')
const overlay = read('src/renderer/overlay.ts')
const css = read('src/renderer/overlay.css')
const html = read('src/renderer/settings.html')
const page = read('src/renderer/settings.ts')
const main = read('src/main/settings-window.ts')
const talking = /<section aria-labelledby="h-talk">[\s\S]*?<\/section>/.exec(html)?.[0] ?? ''

describe('shortcut reminder setting', () => {
  it('is on by default', () => {
    expect(DEFAULT_SETTINGS.showShortcutHint).toBe(true)
    expect(normalizeSettings({}).showShortcutHint).toBe(true)
  })

  it('keeps a stored choice after a restart', () => {
    expect(normalizeSettings({ showShortcutHint: false }).showShortcutHint).toBe(false)
    expect(normalizeSettings({ showShortcutHint: true }).showShortcutHint).toBe(true)
  })

  it('falls back to on for old or invalid settings', () => {
    for (const v of ['no', 0, null, 'false'])
      expect(normalizeSettings({ showShortcutHint: v }).showShortcutHint).toBe(true)
    expect(normalizeSettings(null).showShortcutHint).toBe(true)
  })
})

describe('overlay reminder', () => {
  it('gets the choice with each overlay config, on save and on start', () => {
    expect(main).toMatch(/sendConfig\(\{[^}]*showShortcutHint: s\.showShortcutHint/)
    expect(main).toMatch(/saveSettings\([^)]*\)\s*\n\s*pushOverlayConfig\(\)/)
  })

  it('keeps the reminder hidden until the first config, so an off choice does not flash at start', () => {
    expect(read('src/renderer/index.html')).toContain('<div id="hint" class="hint" hidden></div>')
  })

  it('hides only the reminder element when the choice is off', () => {
    const onConfig = /onConfig\(\(c\) => \{([\s\S]*?)\n\}\)/.exec(overlay)?.[1] ?? ''
    expect(onConfig).toContain("$('hint').hidden = !c.showShortcutHint")
  })

  it('draws the text again on a language or key change, so a restored reminder is current', () => {
    expect(overlay).toMatch(/onLocale\([\s\S]*?drawHint\(\)/)
    expect(overlay).toMatch(/onConfig\(\(c\) => \{[\s\S]*?drawHint\(\)/)
    // drawHint changes the text only, so it keeps a hidden reminder hidden.
    expect(/const drawHint = [\s\S]*?\n\S/.exec(overlay)?.[0]).not.toContain('hidden')
  })

  it('keeps the rules for secondary displays and active states', () => {
    expect(css).toMatch(/body:not\(\.primary\) \.hint \{\s*display: none;/)
    for (const s of ['listening', 'thinking', 'speaking'])
      expect(css).toContain(`[data-state='${s}'] .hint`)
    // The hidden attribute works only while no .hint rule sets a display.
    expect(/\n\.hint \{([^}]*)\}/.exec(css)?.[1]).not.toContain('display')
  })
})

describe('settings window', () => {
  it('has the checkbox in an Appearance group of the Talking section', () => {
    expect(talking).toMatch(/<h3[^>]*data-i18n="settings\.appearance"/)
    expect(talking).toMatch(/<input id="shortcut-hint" type="checkbox" \/>/)
    expect(talking).toContain('data-i18n="settings.showShortcutHint"')
    expect(talking.indexOf('settings.appearance')).toBeLessThan(talking.indexOf('shortcut-hint'))
  })

  it('shows the stored choice and saves the new one', () => {
    expect(page).toContain("$<HTMLInputElement>('shortcut-hint').checked = s.showShortcutHint")
    expect(page).toContain("showShortcutHint: $<HTMLInputElement>('shortcut-hint').checked")
  })

  it('has the texts in both languages', () => {
    expect(en['settings.appearance']).toBe('Appearance')
    expect(en['settings.showShortcutHint']).toBe('Show keyboard shortcut reminder')
    expect(fil['settings.appearance']).toBeTruthy()
    expect(fil['settings.showShortcutHint']).toBeTruthy()
    expect(fil['settings.showShortcutHint']).not.toBe(en['settings.showShortcutHint'])
  })
})
