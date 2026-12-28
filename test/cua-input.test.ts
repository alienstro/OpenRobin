import { expect, test, vi } from 'vitest'
import { CuaInput } from '../src/main/agent/input-cua'
import { normalizeSettings } from '../src/shared/settings'
import { wakeCommand } from '../src/main/wake'

function setup() {
  const native = {
    name: 'libnut',
    start: vi.fn(),
    moveTo: vi.fn(),
    click: vi.fn(),
    scroll: vi.fn(),
    pressKey: vi.fn(),
    typeText: vi.fn(),
    close: vi.fn(),
    releaseAll: vi.fn()
  }
  const driver = {
    open: vi.fn(async () => true),
    send: vi
      .fn<(name: string, args: Record<string, unknown>, signal: AbortSignal) => Promise<void>>()
      .mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined)
  }
  const input = new CuaInput(native, driver, 2)
  return { input, native, driver }
}

test('Robin routes an open request to the agent and keeps the name out of the task', () => {
  expect(wakeCommand('Robin, open Google for me')).toEqual({
    task: true,
    text: 'open Google for me'
  })
})

test('Cua uses Retina pixels and desktop scope for pointer actions', async () => {
  const { input, driver, native } = setup()
  await input.start()
  expect(input.name).toBe('Cua Driver')
  await input.moveTo({ x: 40, y: 20 })
  await input.click('right', 2)
  await input.scroll('down', 3)
  expect(driver.send.mock.calls.map(([name, args]) => [name, args])).toEqual([
    ['move_cursor', { scope: 'desktop', x: 80, y: 40 }],
    ['click', { scope: 'desktop', x: 80, y: 40, button: 'right', count: 2 }],
    ['scroll', { scope: 'desktop', x: 80, y: 40, direction: 'down', by: 'line', amount: 3 }]
  ])
  expect(native.start).not.toHaveBeenCalled()
})

test('Cua maps macOS keys and stops before it sends text', async () => {
  const { input, driver } = setup()
  await input.start()
  await input.pressKey({ key: 'Enter', modifiers: ['meta', 'alt'] })
  expect(driver.send.mock.calls[0].slice(0, 2)).toEqual([
    'press_key',
    { scope: 'desktop', key: 'return', modifiers: ['cmd', 'option'] }
  ])
  const ctl = new AbortController()
  await input.typeText('Robin', ctl.signal)
  expect(driver.send.mock.calls[1][1]).toEqual({ scope: 'desktop', text: 'Robin', delay_ms: 0 })
  ctl.abort()
  await expect(input.typeText('stop', ctl.signal)).rejects.toThrow()
  expect(driver.send).toHaveBeenCalledTimes(2)
})

test.each(['permission', 'connection'])(
  'fallback before any action on %s failure',
  async (reason) => {
    const { input, driver, native } = setup()
    if (reason === 'permission') driver.open.mockResolvedValue(false)
    else driver.open.mockRejectedValue(new Error('offline'))
    await input.start()
    expect(input.name).toBe('libnut')
    await input.moveTo({ x: 10, y: 15 })
    expect(native.moveTo).toHaveBeenCalledWith({ x: 10, y: 15 })
    expect(driver.close).toHaveBeenCalledOnce()
    expect(driver.send).not.toHaveBeenCalled()
  }
)

test('never replay a failed action through native input', async () => {
  const { input, driver, native } = setup()
  await input.start()
  driver.send.mockRejectedValue(new Error('timeout'))
  await expect(input.typeText('Robin', new AbortController().signal)).rejects.toThrow('timeout')
  expect(native.typeText).not.toHaveBeenCalled()
  await input.close()
  expect(driver.close).toHaveBeenCalledOnce()
})

test('closing during startup cannot launch the fallback', async () => {
  const { input, driver, native } = setup()
  let resolve!: (ok: boolean) => void
  driver.open.mockReturnValue(
    new Promise((r) => {
      resolve = r
    })
  )
  const started = input.start()
  await input.close()
  resolve(false)
  await expect(started).rejects.toThrow()
  expect(native.start).not.toHaveBeenCalled()
})

test('native input stays first unless the user enables Cua', () => {
  expect(normalizeSettings({}).cuaDriver).toBe(false)
  expect(normalizeSettings({ cuaDriver: 'true' }).cuaDriver).toBe(false)
  expect(normalizeSettings({ cuaDriver: true }).cuaDriver).toBe(true)
})

test('Stop cancels an active Cua request and blocks the next action', async () => {
  const { input, driver } = setup()
  await input.start()
  driver.send.mockImplementationOnce(
    (_name, _args, signal) =>
      new Promise<void>((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      })
  )
  const move = input.moveTo({ x: 12, y: 20 })
  input.cancel()
  await expect(move).rejects.toThrow()
  await expect(input.pressKey({ key: 'Enter', modifiers: [] })).rejects.toThrow()
  expect(driver.send).toHaveBeenCalledOnce()
})
