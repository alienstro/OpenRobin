import { describe, expect, it, vi } from 'vitest'
import { makeQuitHandler, within } from '../src/main/quit'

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
