import { expect, it, vi } from 'vitest'
import { captureForModel } from '../src/main/capture'

const { bitmap, sources } = vi.hoisted(() => {
  const bitmap = vi.fn(() => Buffer.alloc(8))
  const thumbnail = {
    isEmpty: () => false,
    getSize: () => ({ width: 2, height: 1 }),
    toBitmap: bitmap,
    toJPEG: () => Buffer.from('jpeg')
  }
  return { bitmap, sources: vi.fn(async () => [{ display_id: '1', thumbnail }]) }
})
vi.mock('../src/main/mac-permissions', () => ({ screenStatus: () => 'granted' }))
vi.mock('../src/main/log', () => ({ log: vi.fn() }))
vi.mock('electron', () => {
  const size = { width: 1280, height: 800 }
  const display = { id: 1, size, bounds: { x: 0, y: 0, ...size }, scaleFactor: 2 }
  return {
    desktopCapturer: { getSources: sources },
    screen: { getAllDisplays: () => [display], getPrimaryDisplay: () => display }
  }
})

it('skips native frames for jobs and keeps them for annotations', async () => {
  vi.stubEnv('OPENROBIN_CAPTURE', 'electron')
  try {
    const job = await captureForModel('.', null, 'agent')
    expect(bitmap).not.toHaveBeenCalled()
    expect(sources).toHaveBeenCalledWith({
      types: ['screen'],
      thumbnailSize: { width: 1568, height: 980 }
    })
    const reply = await captureForModel('.', null)
    expect(reply.frames.get(1)?.data).toHaveLength(2)
    expect(job.screens).toEqual(reply.screens)
  } finally {
    vi.unstubAllEnvs()
  }
})
