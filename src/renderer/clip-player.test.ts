import { expect, it, vi } from 'vitest'
import { ClipPlayer } from './mic'

vi.mock('./i18n', () => ({ t: () => 'error' }))

it('reuses the output and cancels old events when a new reply starts', async () => {
  vi.useFakeTimers()
  const start = vi.fn()
  const stop = vi.fn()
  const close = vi.fn(async () => {})
  const event = vi.fn()
  let opens = 0
  class Output {
    constructor() {
      opens++
    }
    currentTime = 1
    close = close
    resume = async () => {}
    decodeAudioData = async () => ({ duration: 0.1 })
    createBufferSource = () => ({ connect: vi.fn(), start, stop })
  }
  vi.stubGlobal('window', globalThis)
  vi.stubGlobal('AudioContext', Output)
  try {
    const player = new ClipPlayer(event)
    player.warm()
    player.enqueue(1, new Uint8Array(1), 0)
    await vi.advanceTimersByTimeAsync(1)
    player.stop()
    player.enqueue(2, new Uint8Array(1), 0)
    await vi.advanceTimersByTimeAsync(110)
    expect(opens).toBe(1)
    expect(start).toHaveBeenLastCalledWith(1)
    expect(stop).toHaveBeenCalledTimes(1)
    expect(event.mock.calls.map(([e]) => e.id)).toEqual([1, 2, 2])
    player.stop()
    await vi.runAllTimersAsync()
    expect(close).toHaveBeenCalledTimes(1)
  } finally {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  }
})
