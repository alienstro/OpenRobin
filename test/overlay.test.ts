// The overlay senders must skip a destroyed window (issue 24).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { IPC } from '../src/shared/ipc'

const fake = vi.hoisted(() => {
  type Listener = (...args: unknown[]) => void
  const emitter = () => {
    const listeners = new Map<string, Listener[]>()
    const on = (name: string, fn: Listener): void => {
      listeners.set(name, [...(listeners.get(name) ?? []), fn])
    }
    return {
      on,
      once: on,
      removeListener: (): void => undefined,
      emit: (name: string, ...args: unknown[]): void => {
        for (const fn of listeners.get(name) ?? []) fn(...args)
      }
    }
  }
  const destroyedError = (): TypeError => new TypeError('Object has been destroyed')

  /** As in Electron: each member of a destroyed window throws. */
  class FakeWindow {
    static all: FakeWindow[] = []
    events = emitter()
    dead = false
    contentsDead = false
    contents = {
      send: vi.fn((): void => {
        if (this.contentsDead) throw destroyedError()
      }),
      once: (): void => undefined,
      isDestroyed: (): boolean => this.contentsDead
    }
    constructor() {
      FakeWindow.all.push(this)
    }
    private check(): void {
      if (this.dead) throw destroyedError()
    }
    get webContents() {
      this.check()
      return this.contents
    }
    isDestroyed = (): boolean => this.dead
    setBounds = (): void => this.check()
    setIgnoreMouseEvents = (): void => this.check()
    setAlwaysOnTop = (): void => this.check()
    setVisibleOnAllWorkspaces = (): void => this.check()
    showInactive = (): void => this.check()
    loadURL = async (): Promise<void> => this.check()
    loadFile = async (): Promise<void> => this.check()
    on = (name: string, fn: Listener): void => this.events.on(name, fn)
    once = (name: string, fn: Listener): void => this.events.on(name, fn)
    destroy(): void {
      this.check()
      this.dead = true
      this.contentsDead = true
      this.events.emit('closed')
    }
  }

  const state = {
    displays: [] as { id: number; bounds: object; scaleFactor: number }[],
    screen: emitter(),
    ipc: emitter(),
    permissionCheck: null as null | ((wc: unknown, permission: string) => boolean)
  }
  return { FakeWindow, state, emitter }
})

vi.mock('electron', () => ({
  BrowserWindow: fake.FakeWindow,
  ipcMain: fake.state.ipc,
  screen: {
    getAllDisplays: () => fake.state.displays,
    getPrimaryDisplay: () => fake.state.displays[0],
    on: (name: string, fn: () => void) => fake.state.screen.on(name, fn)
  },
  session: {
    defaultSession: {
      setPermissionRequestHandler: () => undefined,
      setPermissionCheckHandler: (fn: (wc: unknown, permission: string) => boolean) => {
        fake.state.permissionCheck = fn
      }
    }
  }
}))
vi.mock('../src/main/log', () => ({ log: () => undefined }))

const display = (id: number, width = 1000) => ({
  id,
  bounds: { x: (id - 1) * 1000, y: 0, width, height: 800 },
  scaleFactor: 1
})
const move = { displayId: 1, x: 10, y: 20, source: 'electron' as const }
const MINUTE = 60_000

async function start(displays: number) {
  vi.resetModules()
  fake.FakeWindow.all = []
  fake.state.screen = fake.emitter()
  fake.state.displays = Array.from({ length: displays }, (_, i) => display(i + 1))
  const overlay = await import('../src/main/overlay')
  overlay.createOverlays(() => undefined)
  return { overlay, windows: [...fake.FakeWindow.all] }
}

/** The pointer timer of the main process. */
const follow = (send: (m: typeof move) => void): void => {
  setInterval(() => send(move), 16)
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('overlay windows that are gone (issue 24)', () => {
  it('sends each pointer move to a live overlay', async () => {
    const { overlay, windows } = await start(1)
    follow(overlay.sendBuddyMove)
    vi.advanceTimersByTime(32)
    expect(windows[0]?.contents.send).toHaveBeenCalledTimes(2)
    expect(windows[0]?.contents.send).toHaveBeenLastCalledWith(IPC.buddyMove, move)
  })

  it('stays quiet for a minute after the overlay is destroyed', async () => {
    const { overlay, windows } = await start(1)
    follow(overlay.sendBuddyMove)
    windows[0]?.destroy()
    expect(() => vi.advanceTimersByTime(MINUTE)).not.toThrow()
    expect(overlay.getOverlay()).toBeNull()
  })

  it('stays quiet in the second minute too', async () => {
    const { overlay, windows } = await start(1)
    follow(overlay.sendBuddyMove)
    windows[0]?.destroy()
    expect(() => vi.advanceTimersByTime(2 * MINUTE)).not.toThrow()
  })

  it('keeps the live overlay on the pointer when the other one is destroyed', async () => {
    const { overlay, windows } = await start(2)
    windows[0]?.destroy()
    overlay.sendBuddyMove(move)
    expect(windows[1]?.contents.send).toHaveBeenCalledWith(IPC.buddyMove, move)
  })

  it('stays quiet during a quit, before the window reports that it closed', async () => {
    const { overlay, windows } = await start(1)
    follow(overlay.sendBuddyMove)
    const w = windows[0]!
    w.contentsDead = true
    expect(() => vi.advanceTimersByTime(32)).not.toThrow()
    w.dead = true
    expect(() => vi.advanceTimersByTime(32)).not.toThrow()
    expect(w.contents.send).not.toHaveBeenCalled()
  })

  it('stays quiet when the KWin pointer reports after a close on Linux', async () => {
    const { overlay, windows } = await start(1)
    windows[0]?.destroy()
    expect(() => overlay.sendBuddyMove({ ...move, source: 'kwin' })).not.toThrow()
  })

  it('shows the bubble and the point on the live overlay', async () => {
    const { overlay, windows } = await start(2)
    windows[0]?.destroy()
    const bubble = { text: 'hello' } as Parameters<typeof overlay.sendBubble>[0]
    overlay.sendBubble(bubble)
    overlay.sendPoint(null)
    expect(windows[1]?.contents.send).toHaveBeenCalledWith(IPC.bubble, bubble)
    expect(windows[1]?.contents.send).toHaveBeenCalledWith(IPC.point, null)
  })

  // A stand-in for System Settings: macOS can quit the app while the timers still run.
  it('stays quiet for each update when macOS removes the windows', async () => {
    const { overlay, windows } = await start(2)
    for (const w of windows) w.destroy()
    expect(() => {
      overlay.sendStatus({})
      overlay.sendAnnotations(null)
      overlay.sendAnnotationMoves([])
      overlay.sendStopAudio()
    }).not.toThrow()
  })

  it('answers the microphone paths when the primary overlay is gone', async () => {
    const { overlay, windows } = await start(1)
    const onClip = vi.fn()
    overlay.onClipEvent(onClip)
    windows[0]?.destroy()
    expect(fake.state.permissionCheck?.({}, 'media')).toBe(false)
    expect(() => fake.state.ipc.emit(IPC.clipEvent, { sender: {} }, {})).not.toThrow()
    expect(onClip).not.toHaveBeenCalled()
    // No timer moves here: no window can reply, so the answer must come at once.
    await expect(overlay.stopMic()).resolves.toMatchObject({ ok: false })
  })

  it('makes the overlays again at a display change after one is gone', async () => {
    const { overlay, windows } = await start(2)
    windows[0]?.destroy()
    fake.state.screen.emit('display-metrics-changed')
    expect(() => vi.advanceTimersByTime(300)).not.toThrow()
    const fresh = fake.FakeWindow.all.slice(2)
    expect(fresh).toHaveLength(2)
    overlay.sendBuddyMove(move)
    for (const w of fresh) expect(w.contents.send).toHaveBeenCalledWith(IPC.buddyMove, move)
  })

  it('ignores a late close of a window that a new one replaced', async () => {
    const { overlay, windows } = await start(1)
    fake.state.displays = [display(1), display(2)]
    fake.state.screen.emit('display-added')
    vi.advanceTimersByTime(300)
    windows[0]?.events.emit('closed')
    const fresh = fake.FakeWindow.all[1]!
    overlay.sendBuddyMove(move)
    expect(fresh.contents.send).toHaveBeenCalledWith(IPC.buddyMove, move)
  })
})
