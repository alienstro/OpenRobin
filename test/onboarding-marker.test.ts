import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { en } from '../src/shared/locales/en'
import { fil } from '../src/shared/locales/fil'
import { TYPED_TRIGGERS } from '../src/shared/settings'

// The Marker look of the welcome tour (issue 30). The tests have no DOM, so they read the files.
const html = readFileSync('src/renderer/onboarding.html', 'utf8')
const css = readFileSync('src/renderer/onboarding.css', 'utf8')
const ts = readFileSync('src/renderer/onboarding.ts', 'utf8')
const section = (id: string): string =>
  new RegExp(`<section[^>]*id="${id}"[\\s\\S]*?</section>`).exec(html)?.[0] ?? ''

const STEPS = [
  ['step-key', 'key', 'idle'],
  ['step-mic', 'mic', 'listening'],
  ['step-screen', 'screen', 'thinking'],
  ['step-keys', 'keys', 'pointing'],
  ['step-morning', 'morning', 'speaking'],
  ['step-demo', 'demo', 'pointing']
] as const

const NOTES: Record<string, string> = {
  'onboarding.note.key': 'paste it once. I keep it encrypted on this computer.',
  'onboarding.note.mic': 'say hi! I only listen when you use the key.',
  'onboarding.note.screen': 'one picture per question, then I throw it away.',
  'onboarding.note.keys': 'Alt is a good pick: you rarely press it alone.',
  'onboarding.note.morning': 'up to 3 ideas, once a day. Skip it if you like.',
  'onboarding.note.demo': 'watch the screen: I will ring something for you.'
}
const LABELS: Record<string, string> = {
  'onboarding.progress.key': '1. Key',
  'onboarding.progress.mic': '2. Microphone',
  'onboarding.progress.screen': '3. Screen',
  'onboarding.progress.keys': '4. Shortcuts',
  'onboarding.progress.morning': '5. Mornings',
  'onboarding.progress.demo': '6. Try it'
}

describe('the progress of the tour', () => {
  const list = /<ol[^>]*id="progress"[\s\S]*?<\/ol>/.exec(html)?.[0] ?? ''

  it('has six labelled steps, in the order of the steps', () => {
    expect(list).toMatch(/aria-label="Progress"/)
    const keys = [...list.matchAll(/<li>[\s\S]*?data-i18n="([^"]+)"[\s\S]*?<\/li>/g)].map(
      (m) => m[1]
    )
    expect(keys).toEqual(Object.keys(LABELS))
  })

  it('marks the current step with aria-current and styles the bar from it', () => {
    expect(ts).toMatch(/aria-current/)
    expect(css).toMatch(/\[aria-current='step'\]/)
  })

  it('shows "Step n of 6" in the footer', () => {
    expect(html).toMatch(/<footer[\s\S]*id="step-of"[\s\S]*<\/footer>/)
    expect(ts).toMatch(/'onboarding\.stepOf'/)
  })
})

describe('the robin on each step', () => {
  it.each(STEPS)('%s shows its own robin and note', (id, name, pose) => {
    const s = section(id)
    expect(s, id).toContain(`src="./assets/mascot/robin-${pose}.png"`)
    expect(s, id).toMatch(new RegExp(`class="note"[^>]*data-i18n="onboarding\\.note\\.${name}"`))
  })

  it('writes only the notes in Kalam', () => {
    const rules = [...css.matchAll(/([^{}]+){([^}]*)}/g)].filter((m) =>
      m[2]!.includes('--font-note')
    )
    expect(rules.map((m) => m[1]!.trim())).toEqual(['.robin .note'])
  })
})

describe('the "Tap a key twice" choices', () => {
  const step = section('step-keys')
  // "Custom keys" needs the key recorder, so only Settings offers it (ADR 0019).
  const tourTriggers = TYPED_TRIGGERS.filter((t) => t !== 'custom')

  it('are one native radio for each trigger', () => {
    expect(step).toMatch(/<fieldset[^>]*id="typed"/)
    const values = [...step.matchAll(/type="radio" name="typed" value="([^"]+)"/g)].map((m) => m[1])
    expect(values).toEqual(tourTriggers)
  })

  it('each choice has a hand-drawn ring that a screen reader skips', () => {
    const rings = [
      ...step.matchAll(/<svg\s+class="ring"[^>]*aria-hidden="true"[\s\S]*?<\/svg\s*>/g)
    ]
    expect(rings).toHaveLength(tourTriggers.length)
  })

  it('the selected choice has the highlighter and the ring', () => {
    expect(css).toMatch(
      /linear-gradient\(\s*transparent 55%,\s*var\(--highlighter\) 55%,\s*var\(--highlighter\) 90%,\s*transparent 90%\s*\)/
    )
    expect(css).toMatch(/:has\(input:checked\)[^{]*\.ring/)
  })
})

describe('the look of the tour', () => {
  it('links only the shared values and its own CSS (ADR 0006)', () => {
    const links = [...html.matchAll(/<link rel="stylesheet" href="\.\/([^"]+)"/g)].map((m) => m[1])
    expect(links).toEqual(['tokens.css', 'onboarding.css'])
  })

  it('holds no raw colour', () => {
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i)
  })

  it('shows the status lines in the OK and the danger colours', () => {
    expect(css).toMatch(/\.status\.ok\s*{[^}]*color:\s*var\(--ok\)/)
    expect(css).toMatch(/\.status\.bad\s*{[^}]*color:\s*var\(--danger\)/)
  })

  it('keeps "Skip tour" as a skip', () => {
    expect(html).toMatch(/<button id="skip"[^>]*data-i18n="onboarding\.skipTour"/)
    expect(ts).toMatch(/\$\('skip'\)\.addEventListener\('click', \(\) => api\.finish\(true\)\)/)
  })
})

describe('the texts of the tour', () => {
  it('has the robin notes and the progress labels in English', () => {
    for (const [k, v] of Object.entries({ ...NOTES, ...LABELS })) {
      expect((en as Record<string, string>)[k], k).toBe(v)
    }
    expect(en['onboarding.stepOf']).toBe('Step {n} of {total}')
  })

  it('has them in Filipino', () => {
    for (const k of [...Object.keys({ ...NOTES, ...LABELS }), 'onboarding.stepOf']) {
      expect((fil as Record<string, string>)[k]?.trim(), k).toBeTruthy()
    }
  })
})
