import { afterEach, describe, expect, it, vi } from 'vitest'
import { ChordTracker, HoldGate, KEY, MAC_PTT_CHORD, type ChordGroups } from '../src/shared/chord'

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
