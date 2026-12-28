import { EventEmitter } from 'node:events'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// The GlobalShortcuts portal is a fake. The listener count shows a leak (issue 7, N2).
const gs = Object.assign(new EventEmitter(), {
  CreateSession: vi.fn(async () => undefined),
  BindShortcuts: vi.fn(async () => undefined)
})
const close = vi.fn(async () => undefined)
const created = { code: 0, results: { session_handle: { value: '/session/1' } } }

vi.mock('../src/main/dbus-types', () => ({
  registerAppId: async () => undefined,
  portalRequest: async (_bus: unknown, tag: string) =>
    tag.endsWith('_c') ? created : { code: 0, results: {} },
  getBus: () => ({
    getProxyObject: async (_name: string, _path: string) => ({
      getInterface: (name: string) => (name.endsWith('Session') ? { Close: close } : gs)
    }),
    path: 'x'
  })
}))
vi.mock('../src/main/cursor', () => ({
  getLastPointer: () => null,
  getPointerSource: () => 'kwin'
}))
vi.mock('../src/main/key-hook', () => ({ subscribeKeys: vi.fn(async () => () => undefined) }))
vi.mock('../src/main/mac-permissions', () => ({ hasAccessibility: vi.fn() }))
vi.mock('../src/main/log', () => ({ log: () => undefined }))

import { hasAccessibility } from '../src/main/mac-permissions'
import { subscribeKeys } from '../src/main/key-hook'
import { startTakeBack } from '../src/main/agent/takeback'

describe('take back on Wayland', () => {
  beforeEach(() => {
    gs.removeAllListeners()
    gs.BindShortcuts.mockReset().mockResolvedValue(undefined)
    close.mockClear()
  })

  it('removes the Activated listener when the job ends, so 5 jobs leave none', async () => {
    for (let i = 0; i < 5; i++) {
      const tb = await startTakeBack(true, () => undefined)
      expect(tb.channels).toContain('Esc')
      expect(gs.listenerCount('Activated')).toBe(1)
      await tb.end()
      expect(gs.listenerCount('Activated')).toBe(0)
    }
    expect(close).toHaveBeenCalledTimes(5)
  })

  it('closes the session and the listener when BindShortcuts throws', async () => {
    gs.BindShortcuts.mockRejectedValue(new Error('boom'))
    const tb = await startTakeBack(true, () => undefined)
    expect(tb.channels).toEqual(['mouse'])
    expect(close).toHaveBeenCalledOnce()
    expect(gs.listenerCount('Activated')).toBe(0)
    await tb.end()
  })

  it('stops the job when the user presses Esc', async () => {
    const onStop = vi.fn()
    const tb = await startTakeBack(true, onStop)
    gs.emit('Activated', '/session/1', 'agent-stop')
    expect(onStop).toHaveBeenCalledWith('esc')
    await tb.end()
  })
})

it.each([false, true])(
  'checks existing Mac access before the Esc listener (%s)',
  async (access) => {
    vi.mocked(hasAccessibility).mockReturnValue(access)
    vi.mocked(subscribeKeys).mockClear()
    const tb = await startTakeBack(false, () => undefined)
    try {
      expect(hasAccessibility).toHaveBeenCalledWith(false)
      expect(subscribeKeys).toHaveBeenCalledTimes(access ? 1 : 0)
      expect(tb.channels).toEqual(access ? ['mouse', 'Esc'] : ['mouse'])
    } finally {
      await tb.end()
    }
  }
)
