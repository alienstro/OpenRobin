/** Issue #60: the user's own push-to-talk and ask-box keys (ADR 0019). */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS, type Settings } from '../src/shared/settings'
import { en, type MessageKey } from '../src/shared/locales/en'
import { fil } from '../src/shared/locales/fil'

let onKey: (type: 'down' | 'up', keycode: number) => void = () => undefined
const registered = new Map<string, () => void>()
const refused = new Set<string>()
vi.mock('electron', () => ({
  globalShortcut: {
    register: (accel: string, cb: () => void) => {
      if (refused.has(accel) || registered.has(accel)) return false
      registered.set(accel, cb)
      return true
    },
    unregister: (accel: string) => registered.delete(accel)
  }
}))
vi.mock('../src/main/key-hook', () => ({
  subscribeKeys: async (l: { onKey: typeof onKey }) => {
    onKey = l.onKey
    return () => (onKey = () => undefined)
  }
}))
vi.mock('../src/main/mac-permissions', () => ({ hasAccessibility: () => true }))
vi.mock('../src/main/log', () => ({ log: () => undefined }))
const openTyped = vi.fn()
vi.mock('../src/main/loop', () => ({ openTyped: () => openTyped() }))
vi.mock('../src/main/tracker', () => ({ noteClick: () => undefined }))
vi.mock('../src/main/settings-store', () => ({ getSettings: () => DEFAULT_SETTINGS }))

const { startMacHotkey, stopMacHotkey } = await import('../src/main/mac-hotkey')
const { applyTypedTrigger, stopTypedTrigger } = await import('../src/main/key-trigger')
const { keysProblem, rebindKeys } = await import('../src/main/rebind')

const [CTRL, ALT, SHIFT] = [29, 56, 42]

afterEach(() => {
  vi.useRealTimers()
  stopMacHotkey()
  stopTypedTrigger()
  registered.clear()
  refused.clear()
  openTyped.mockClear()
})

describe('the macOS key hook with stored keys', () => {
  it('a stop while the hook loads leaves no listener', async () => {
    vi.useFakeTimers()
    const events: string[] = []
    const started = startMacHotkey(
      { onDown: () => events.push('down'), onUp: () => events.push('up') },
      ['Control', 'Shift']
    )
    stopMacHotkey()
    await started
    onKey('down', CTRL)
    onKey('down', SHIFT)
    vi.advanceTimersByTime(200)
    expect(events).toEqual([])
  })

  it('Control+Shift records while held and sends on release; Control+Option does nothing', async () => {
    vi.useFakeTimers()
    const events: string[] = []
    await startMacHotkey({ onDown: () => events.push('down'), onUp: () => events.push('up') }, [
      'Control',
      'Shift'
    ])
    onKey('down', CTRL)
    onKey('down', ALT)
    vi.advanceTimersByTime(500)
    onKey('up', ALT)
    onKey('up', CTRL)
    expect(events).toEqual([])
    onKey('down', CTRL)
    onKey('down', SHIFT)
    vi.advanceTimersByTime(200)
    expect(events).toEqual(['down'])
    onKey('up', SHIFT)
    expect(events).toEqual(['down', 'up'])
  })

  it('a stop while the keys are held sends key up', async () => {
    vi.useFakeTimers()
    const events: string[] = []
    await startMacHotkey({ onDown: () => events.push('down'), onUp: () => events.push('up') }, [
      'Control',
      'Shift'
    ])
    onKey('down', CTRL)
    onKey('down', SHIFT)
    vi.advanceTimersByTime(200)
    stopMacHotkey()
    expect(events).toEqual(['down', 'up'])
  })
})

describe('the ask box on custom keys', () => {
  const custom: Settings = {
    ...DEFAULT_SETTINGS,
    typedTrigger: 'custom',
    askKeys: ['Control', 'Shift', 'A']
  }

  it('opens the ask box on Control+Shift+A', async () => {
    const r = await applyTypedTrigger(custom)
    expect(r.ok).toBe(true)
    expect(r.status).toMatch(/Shift\+A/)
    registered.get('Control+Shift+A')?.()
    expect(openTyped).toHaveBeenCalledOnce()
  })

  it('reports a refusal of the OS', async () => {
    refused.add('Control+Shift+A')
    const r = await applyTypedTrigger(custom)
    expect(r.ok).toBe(false)
    expect(registered.size).toBe(0)
  })

  it('lets the keys go when the trigger changes back to a double tap', async () => {
    await applyTypedTrigger(custom)
    await applyTypedTrigger({ ...custom, typedTrigger: 'off' })
    expect(registered.size).toBe(0)
  })
})

describe('rebindKeys', () => {
  const prev: Settings = { ...DEFAULT_SETTINGS }
  const deps = (pttOk: (k: readonly string[]) => boolean, askOk: (s: Settings) => boolean) => {
    const log: string[] = []
    return {
      log,
      d: {
        bindPtt: async (k: readonly string[]) => (
          log.push(`ptt ${k.join('+') || 'default'}`),
          pttOk(k)
        ),
        bindAsk: async (s: Settings) => (
          log.push(`ask ${s.typedTrigger}`),
          { status: '', ok: askOk(s) }
        ),
        releaseAsk: () => log.push('release ask')
      }
    }
  }

  it('binds the new keys and keeps them when the OS accepts them', async () => {
    const { log, d } = deps(
      () => true,
      () => true
    )
    const next = { ...prev, pttKeys: ['Control', 'Shift', 'K'] }
    expect(await rebindKeys(prev, next, d)).toBe(true)
    expect(log).toEqual(['release ask', 'ptt Control+Shift+K', 'ask double-ctrl'])
  })

  it('does not bind push-to-talk again when its keys did not change', async () => {
    const { log, d } = deps(
      () => true,
      () => true
    )
    expect(await rebindKeys(prev, { ...prev }, d)).toBe(true)
    expect(log).toEqual(['release ask', 'ask double-ctrl'])
  })

  it('binds the old keys again when the OS refuses the new push-to-talk keys', async () => {
    const { log, d } = deps(
      (k) => k.length === 0,
      () => true
    )
    const next = { ...prev, pttKeys: ['Control', 'Shift', 'K'] }
    expect(await rebindKeys(prev, next, d)).toBe(false)
    expect(log).toEqual([
      'release ask',
      'ptt Control+Shift+K',
      'ptt default',
      'ask double-ctrl'
    ])
  })

  it('binds the old keys again when the OS refuses the new ask keys', async () => {
    const { log, d } = deps(
      () => true,
      (s) => s.typedTrigger !== 'custom'
    )
    const next: Settings = { ...prev, pttKeys: ['Control', 'Shift', 'K'], typedTrigger: 'custom' }
    expect(await rebindKeys(prev, next, d)).toBe(false)
    expect(log).toEqual([
      'release ask',
      'ptt Control+Shift+K',
      'ask custom',
      'ptt default',
      'ask double-ctrl'
    ])
  })
})

describe('keysProblem (the check in the main process)', () => {
  const prev = DEFAULT_SETTINGS

  it('refuses a new modifier-only push-to-talk chord when the key hook is off', () => {
    const s = { ...prev, pttKeys: ['Control', 'Shift'] }
    expect(keysProblem(prev, s, false)).toBe('needsKey')
    expect(keysProblem(prev, s, true)).toBeNull()
  })

  it('does not block a save when a stored chord only fits the key hook', () => {
    const s = { ...prev, pttKeys: ['Control', 'Shift'] }
    expect(keysProblem(s, { ...s, showCaptions: false }, false)).toBeNull()
  })

  it('refuses the same keys for push-to-talk and the ask box', () => {
    const keys = ['Control', 'Shift', 'K']
    const s: Settings = { ...prev, pttKeys: keys, askKeys: keys, typedTrigger: 'custom' }
    expect(keysProblem(prev, s, false)).toBe('same')
  })

  it('accepts the default keys on both paths', () => {
    const s: Settings = { ...prev, typedTrigger: 'custom' }
    expect(keysProblem(prev, s, true)).toBeNull()
    expect(keysProblem(prev, s, false)).toBeNull()
  })
})

describe('the recorder texts', () => {
  it('each problem of a chord has an English and a Filipino text', () => {
    const problems = ['unsupported', 'tooMany', 'escape', 'noModifier', 'needsKey', 'same']
    for (const p of [...problems, 'refused', 'recording', 'change', 'reset', 'needsKeyHint']) {
      const key = `keys.${p}` as MessageKey
      expect(en[key], key).toBeTruthy()
      expect(fil[key], key).toBeTruthy()
      expect(fil[key], key).not.toBe(en[key])
    }
  })
})
