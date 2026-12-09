/** The globalShortcut fallback: a toggle on macOS, a 600 ms release guess elsewhere (ADR 0010). */
import { afterEach, describe, expect, it, vi } from 'vitest'

let press: () => void = () => undefined
vi.mock('electron', () => ({
  globalShortcut: {
    register: (_accel: string, cb: () => void) => {
      press = cb
      return true
    }
  }
}))
vi.mock('dbus-next', () => ({ default: {} }))
vi.mock('../src/main/log', () => ({ log: () => undefined }))

const { startGlobalShortcutHotkey } = await import('../src/main/hotkey')

function start(toggle: boolean) {
  const events: string[] = []
  startGlobalShortcutHotkey(
    { onDown: () => events.push('down'), onUp: () => events.push('up') },
    toggle
  )
  return events
}

afterEach(() => vi.useRealTimers())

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
