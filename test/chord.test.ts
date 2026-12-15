import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ChordRecorder,
  ChordTracker,
  DEFAULT_ASK,
  DEFAULT_PTT_HOOK,
  DEFAULT_PTT_SHORTCUT,
  HoldGate,
  KEY,
  MAC_PTT_CHORD,
  chordLabel,
  chordProblem,
  keyFromCode,
  normalizeChord,
  resolveAsk,
  resolvePtt,
  toAccelerator,
  toGroups,
  type ChordGroups
} from '../src/shared/chord'
import { normalizeSettings } from '../src/shared/settings'

const [CTRL, ALT, SPACE] = [KEY.ctrl[0], KEY.alt[0], KEY.space[0]]
const DEFAULT_PTT_CHORD: ChordGroups = [KEY.ctrl, KEY.alt, KEY.space]

describe('ChordTracker', () => {
  it('reports down when the last key of the chord goes down', () => {
    const c = new ChordTracker(DEFAULT_PTT_CHORD)
    expect(c.handle('down', CTRL)).toBeNull()
    expect(c.handle('down', ALT)).toBeNull()
    expect(c.handle('down', SPACE)).toBe('down')
  })

  it('reports up once, when the first key of the chord is released', () => {
    const c = new ChordTracker(DEFAULT_PTT_CHORD)
    ;[CTRL, ALT, SPACE].forEach((k) => c.handle('down', k))
    expect(c.handle('up', SPACE)).toBe('up')
    expect(c.handle('up', ALT)).toBeNull()
    expect(c.handle('up', CTRL)).toBeNull()
  })

  it('ignores key auto-repeat', () => {
    const c = new ChordTracker(DEFAULT_PTT_CHORD)
    ;[CTRL, ALT, SPACE].forEach((k) => c.handle('down', k))
    expect(c.handle('down', SPACE)).toBeNull()
  })

  it('accepts the right-hand modifier keys', () => {
    const c = new ChordTracker(DEFAULT_PTT_CHORD)
    c.handle('down', KEY.ctrl[1])
    c.handle('down', KEY.alt[1])
    expect(c.handle('down', SPACE)).toBe('down')
  })

  it('does not fire for another key', () => {
    const c = new ChordTracker(DEFAULT_PTT_CHORD)
    c.handle('down', CTRL)
    expect(c.handle('down', 30)).toBeNull()
  })

  it('reset reports up only when the chord was down', () => {
    const c = new ChordTracker(DEFAULT_PTT_CHORD)
    expect(c.reset()).toBeNull()
    ;[CTRL, ALT, SPACE].forEach((k) => c.handle('down', k))
    expect(c.reset()).toBe('up')
    expect(c.handle('down', SPACE)).toBeNull()
  })
})

describe('MAC_PTT_CHORD', () => {
  it('is Control+Option, with no letter key', () => {
    const c = new ChordTracker(MAC_PTT_CHORD)
    c.handle('down', CTRL)
    expect(c.handle('down', ALT)).toBe('down')
    expect(c.handle('up', CTRL)).toBe('up')
  })
})

describe('HoldGate', () => {
  afterEach(() => vi.useRealTimers())

  const setup = (): { gate: HoldGate; log: string[] } => {
    vi.useFakeTimers()
    const log: string[] = []
    return {
      gate: new HoldGate(
        150,
        () => log.push('down'),
        () => log.push('up')
      ),
      log
    }
  }

  it('fires down after the delay and up on release', () => {
    const { gate, log } = setup()
    gate.change('down')
    vi.advanceTimersByTime(149)
    expect(log).toEqual([])
    vi.advanceTimersByTime(1)
    gate.change('up')
    expect(log).toEqual(['down', 'up'])
  })

  it('stays silent for a short press', () => {
    const { gate, log } = setup()
    gate.change('down')
    vi.advanceTimersByTime(100)
    gate.change('up')
    vi.advanceTimersByTime(500)
    expect(log).toEqual([])
  })

  it('stays silent when another key comes before the delay', () => {
    const { gate, log } = setup()
    gate.change('down')
    gate.otherKey()
    vi.advanceTimersByTime(500)
    gate.change('up')
    expect(log).toEqual([])
  })

  it('keeps the hold when another key comes after it fired', () => {
    const { gate, log } = setup()
    gate.change('down')
    vi.advanceTimersByTime(200)
    gate.otherKey()
    gate.change('up')
    expect(log).toEqual(['down', 'up'])
  })
})

// Issue #60: the user records their own push-to-talk and ask-box keys (ADR 0019).
describe('normalizeChord', () => {
  it('puts the modifiers first, in a fixed order, and drops a repeated key', () => {
    expect(normalizeChord(['K', 'Shift', 'Control', 'Shift'])).toEqual(['Control', 'Shift', 'K'])
  })

  it('refuses an unknown key name, an empty list and a value that is not a list', () => {
    expect(normalizeChord(['Control', 'Banana'])).toBeNull()
    expect(normalizeChord([])).toBeNull()
    expect(normalizeChord('Control+K')).toBeNull()
  })
})

describe('chordProblem', () => {
  const hook = { modifierOnly: true }
  const shortcut = { modifierOnly: false }

  it('accepts a modifier and one key, and a modifier-only chord on the key hook', () => {
    expect(chordProblem(['Control', 'Shift', 'K'], shortcut)).toBeNull()
    expect(chordProblem(['Control', 'Shift'], hook)).toBeNull()
  })

  it('refuses a chord with no modifier (only "K")', () => {
    expect(chordProblem(['K'], hook)).toBe('noModifier')
  })

  it('refuses Escape, the stop key of the agent', () => {
    expect(chordProblem(['Control', 'Escape'], hook)).toBe('escape')
  })

  it('refuses a modifier-only chord for globalShortcut, which needs a non-modifier key', () => {
    expect(chordProblem(['Control', 'Alt'], shortcut)).toBe('needsKey')
  })

  it('refuses the keys of the other shortcut, but not a chord that only shares keys', () => {
    const other = ['Control', 'Shift', 'A']
    expect(chordProblem(['Control', 'Shift', 'A'], { ...shortcut, other })).toBe('same')
    expect(chordProblem(['Control', 'Shift'], { ...hook, other })).toBeNull()
  })

  it('refuses an unknown key and more than 3 keys', () => {
    expect(chordProblem(['Control', '?'], shortcut)).toBe('unsupported')
    expect(chordProblem(['Control', 'Alt', 'Shift', 'K'], shortcut)).toBe('tooMany')
  })
})

describe('the forms of a chord', () => {
  it('gives the uiohook groups of the key hook', () => {
    expect(toGroups(['Control', 'Shift'])).toEqual([KEY.ctrl, [42, 54]])
    expect(toGroups(DEFAULT_PTT_HOOK)).toEqual(MAC_PTT_CHORD)
  })

  it('gives the Electron accelerator', () => {
    expect(toAccelerator(['Control', 'Shift', 'K'])).toBe('Control+Shift+K')
  })

  it('names the keys as each platform does', () => {
    expect(chordLabel(['Control', 'Alt', 'Super', 'Space'], true)).toBe('Ctrl+Option+Cmd+Space')
    expect(chordLabel(['Control', 'Alt', 'Super', 'Space'], false)).toBe('Ctrl+Alt+Super+Space')
  })
})

describe('the default keys', () => {
  it('are the keys of today when nothing is stored', () => {
    expect(resolvePtt([], true)).toEqual(['Control', 'Alt'])
    expect(resolvePtt([], false)).toEqual(['Control', 'Alt', 'Space'])
    expect(resolveAsk([])).toEqual(['Control', 'Alt', 'A'])
    expect(DEFAULT_PTT_SHORTCUT).toEqual(['Control', 'Alt', 'Space'])
    expect(DEFAULT_ASK).toEqual(['Control', 'Alt', 'A'])
  })

  it('use the stored keys, but a modifier-only chord is the default for globalShortcut', () => {
    expect(resolvePtt(['Control', 'Shift'], true)).toEqual(['Control', 'Shift'])
    expect(resolvePtt(['Control', 'Shift'], false)).toEqual(DEFAULT_PTT_SHORTCUT)
    expect(resolvePtt(['Control', 'Shift', 'K'], false)).toEqual(['Control', 'Shift', 'K'])
    expect(resolveAsk(['Control', 'Shift', 'A'])).toEqual(['Control', 'Shift', 'A'])
  })
})

describe('the stored chords in the settings file', () => {
  it('keeps a valid chord', () => {
    const s = normalizeSettings({
      pttKeys: ['Shift', 'Control'],
      askKeys: ['Control', 'Shift', 'A']
    })
    expect(s.pttKeys).toEqual(['Control', 'Shift'])
    expect(s.askKeys).toEqual(['Control', 'Shift', 'A'])
  })

  it('falls back to the default (an empty list) for an invalid chord', () => {
    for (const bad of [['K'], ['Control', 'Escape'], ['Control', 'Banana'], 'Control+K', 7]) {
      const s = normalizeSettings({ pttKeys: bad, askKeys: bad })
      expect(s.pttKeys, String(bad)).toEqual([])
      expect(s.askKeys, String(bad)).toEqual([])
    }
  })

  it('refuses a modifier-only ask chord and an ask chord equal to push-to-talk', () => {
    expect(normalizeSettings({ askKeys: ['Control', 'Shift'] }).askKeys).toEqual([])
    const same = ['Control', 'Shift', 'K']
    expect(normalizeSettings({ pttKeys: same, askKeys: same }).askKeys).toEqual([])
  })

  it('keeps an ask chord equal to the fallback default, because the macOS hook does not use it', () => {
    const askKeys = ['Control', 'Alt', 'Space']
    expect(normalizeSettings({ pttKeys: [], askKeys }).askKeys).toEqual(askKeys)
  })

  it('keeps the double-tap triggers and adds "custom"', () => {
    for (const t of ['double-ctrl', 'double-alt', 'double-shift', 'off', 'custom']) {
      expect(normalizeSettings({ typedTrigger: t }).typedTrigger).toBe(t)
    }
  })
})

describe('keyFromCode', () => {
  it('maps the DOM key codes to key names, left and right alike', () => {
    expect(keyFromCode('ControlRight')).toBe('Control')
    expect(keyFromCode('AltLeft')).toBe('Alt')
    expect(keyFromCode('MetaLeft')).toBe('Super')
    expect(keyFromCode('KeyK')).toBe('K')
    expect(keyFromCode('Digit7')).toBe('7')
    expect(keyFromCode('F5')).toBe('F5')
    expect(keyFromCode('Space')).toBe('Space')
    expect(keyFromCode('Escape')).toBe('Escape')
    expect(keyFromCode('Tab')).toBe('?')
  })
})

describe('ChordRecorder', () => {
  it('gives the held keys when the first key goes up', () => {
    const r = new ChordRecorder()
    expect(r.handle('down', 'ControlLeft')).toBeNull()
    expect(r.handle('down', 'ShiftLeft')).toBeNull()
    expect(r.handle('down', 'ShiftLeft')).toBeNull()
    expect(r.handle('down', 'KeyK')).toBeNull()
    expect(r.handle('up', 'KeyK')).toEqual(['Control', 'Shift', 'K'])
  })

  it('cancels on Escape alone, so the old chord stays', () => {
    expect(new ChordRecorder().handle('down', 'Escape')).toBe('cancel')
  })

  it('records Escape inside a chord, so the check can refuse it', () => {
    const r = new ChordRecorder()
    r.handle('down', 'ControlLeft')
    r.handle('down', 'Escape')
    const keys = r.handle('up', 'Escape')
    expect(keys).toEqual(['Control', 'Escape'])
    expect(chordProblem(keys as string[], { modifierOnly: true })).toBe('escape')
  })

  it('ignores a key up that came before any key down', () => {
    expect(new ChordRecorder().handle('up', 'KeyK')).toBeNull()
  })
})
