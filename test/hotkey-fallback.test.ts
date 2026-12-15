/** The globalShortcut fallback: a toggle on macOS, a 600 ms release guess elsewhere (ADR 0010). */
import { afterEach, describe, expect, it, vi } from 'vitest'

let press: () => void = () => undefined
/** The calls to globalShortcut, in order. An accelerator in `refused` fails to register. */
const calls: string[] = []
const refused = new Set<string>()
vi.mock('electron', () => ({
  globalShortcut: {
    register: (accel: string, cb: () => void) => {
      calls.push(`register ${accel}`)
      if (refused.has(accel)) return false
      press = cb
      return true
    },
    unregister: (accel: string) => calls.push(`unregister ${accel}`)
  }
}))
vi.mock('dbus-next', () => ({ default: {} }))
vi.mock('../src/main/log', () => ({ log: () => undefined }))

const { startGlobalShortcutHotkey, stopGlobalShortcutHotkey } = await import('../src/main/hotkey')

function start(toggle: boolean) {
  const events: string[] = []
  startGlobalShortcutHotkey(
    { onDown: () => events.push('down'), onUp: () => events.push('up') },
    toggle
  )
  return events
}

afterEach(() => {
  vi.useRealTimers()
  stopGlobalShortcutHotkey()
  calls.length = 0
  refused.clear()
})

describe('the macOS toggle', () => {
  it('starts on the first press and stops on the second press, with no timer', () => {
    vi.useFakeTimers()
    const events = start(true)
    press()
    vi.advanceTimersByTime(5000)
    expect(events).toEqual(['down'])
    press()
    expect(events).toEqual(['down', 'up'])
  })
})

describe('the auto-repeat guess', () => {
  it('stays down while repeats come and goes up 600 ms after the last one', () => {
    vi.useFakeTimers()
    const events = start(false)
    press()
    vi.advanceTimersByTime(500)
    press()
    vi.advanceTimersByTime(500)
    expect(events).toEqual(['down'])
    vi.advanceTimersByTime(100)
    expect(events).toEqual(['down', 'up'])
  })
})

// Issue #60: the user's own keys, bound again at once after Save.
describe('custom keys', () => {
  const h = { onDown: () => undefined, onUp: () => undefined }

  it('unregisters the old keys before it registers the new keys', () => {
    startGlobalShortcutHotkey(h, false, 'Control+Alt+Space')
    calls.length = 0
    expect(startGlobalShortcutHotkey(h, false, 'Control+Shift+Space')).toBe(true)
    expect(calls).toEqual(['unregister Control+Alt+Space', 'register Control+Shift+Space'])
  })

  it('returns false when the OS refuses the keys, and holds no keys then', () => {
    refused.add('Control+Shift+K')
    expect(startGlobalShortcutHotkey(h, true, 'Control+Shift+K')).toBe(false)
    calls.length = 0
    stopGlobalShortcutHotkey()
    expect(calls).toEqual([])
  })

  it('a stop sends key up when the keys were down, so no recording stays open', () => {
    const events = start(true)
    press()
    stopGlobalShortcutHotkey()
    expect(events).toEqual(['down', 'up'])
  })
})
