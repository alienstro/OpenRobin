import { describe, expect, it, vi } from 'vitest'
import { EventEmitter } from 'node:events'
import { installSignalQuit, makeQuitHandler, SIGNAL_EXIT_MS, within } from '../src/main/quit'

describe('quit path (review S4)', () => {
  it('shuts down first, then asks to quit again, and lets the second quit pass', async () => {
    const order: string[] = []
    const quit = vi.fn(() => order.push('quit'))
    const handler = makeQuitHandler(async () => void order.push('shutdown'), quit)
    const first = { preventDefault: vi.fn() }
    handler(first)
    expect(first.preventDefault).toHaveBeenCalledOnce()
    await vi.waitFor(() => expect(quit).toHaveBeenCalledOnce())
    expect(order).toEqual(['shutdown', 'quit'])
    const second = { preventDefault: vi.fn() }
    handler(second)
    expect(second.preventDefault).not.toHaveBeenCalled()
  })

  it('still quits when the shutdown fails', async () => {
    const quit = vi.fn()
    makeQuitHandler(() => Promise.reject(new Error('boom')), quit)({ preventDefault: () => {} })
    await vi.waitFor(() => expect(quit).toHaveBeenCalledOnce())
  })

  it('does not wait for a slow server for more than the limit', async () => {
    vi.useFakeTimers()
    let done = false
    void within(new Promise(() => {}), 2000).then(() => (done = true))
    await vi.advanceTimersByTimeAsync(2000)
    expect(done).toBe(true)
    vi.useRealTimers()
  })
})

describe('signal quit (issue 15)', () => {
  const setup = (): { proc: EventEmitter; quit: () => void; exit: () => void } => {
    const proc = new EventEmitter()
    const quit = vi.fn()
    const exit = vi.fn()
    installSignalQuit(proc as never, quit, exit)
    return { proc, quit, exit }
  }
  it('quits on the first SIGTERM and on SIGINT', () => {
    for (const sig of ['SIGTERM', 'SIGINT']) {
      const { proc, quit } = setup()
      proc.emit(sig)
      expect(quit).toHaveBeenCalledOnce()
    }
  })
  it('exits at once on a second signal', () => {
    const { proc, exit } = setup()
    proc.emit('SIGTERM')
    expect(exit).not.toHaveBeenCalled()
    proc.emit('SIGTERM')
    expect(exit).toHaveBeenCalledOnce()
  })
  it('exits when the quit path stalls', () => {
    vi.useFakeTimers()
    const { proc, exit } = setup()
    proc.emit('SIGTERM')
    vi.advanceTimersByTime(SIGNAL_EXIT_MS)
    expect(exit).toHaveBeenCalledOnce()
    vi.useRealTimers()
  })
})
