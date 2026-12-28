/** The Mac permission rows of Settings: when macOS shows its own prompt, and when a page opens. */
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MacPane } from '../src/shared/ipc'

const mac = vi.hoisted(() => {
  const platform = process.platform
  Object.defineProperty(process, 'platform', { value: 'darwin' })
  return { platform, status: {} as Record<string, string>, trusted: false }
})
type Handler = (e: { sender: unknown }, arg?: unknown) => unknown
const handlers = new Map<string, Handler>()
const openExternal = vi.fn(async () => undefined)
const askForMediaAccess = vi.fn(async () => true)
const isTrustedAccessibilityClient = vi.fn((_prompt: boolean) => mac.trusted)
vi.mock('electron', () => ({
  app: {},
  BrowserWindow: class {},
  ipcMain: { handle: (c: string, fn: Handler) => handlers.set(c, fn), on: () => undefined },
  shell: { openExternal },
  systemPreferences: {
    askForMediaAccess,
    isTrustedAccessibilityClient,
    getMediaAccessStatus: (kind: string) => mac.status[kind]
  }
}))
vi.mock('../src/main/log', () => ({ log: () => undefined }))
// settings-window.ts loads these, and no handler of this test uses them.
vi.mock('../src/main/browser', () => ({}))
vi.mock('../src/main/routines/ipc', () => ({}))
vi.mock('../src/main/mcp/ipc', () => ({}))
vi.mock('../src/main/keystore', () => ({}))
vi.mock('../src/main/key-trigger', () => ({}))
vi.mock('../src/main/rebind', () => ({}))
vi.mock('../src/main/loop', () => ({}))
vi.mock('../src/main/models', () => ({}))
vi.mock('../src/main/settings-store', () => ({}))
vi.mock('../src/main/overlay', () => ({}))
vi.mock('../src/main/updater', () => ({ onUpdateState: () => undefined }))

const { requestMacPermission } = await import('../src/main/mac-permissions')
const { registerSettingsIpc, trustWindow } = await import('../src/main/settings-window')
const { IPC } = await import('../src/shared/ipc')

const settings = {}
registerSettingsIpc()
trustWindow(() => ({ isDestroyed: () => false, webContents: settings }) as never)

const page = (name: string): string =>
  `x-apple.systempreferences:com.apple.preference.security?Privacy_${name}`
/** The calls that the user can see: a macOS prompt or a page of System Settings. */
const seen = (): unknown[] => [
  ...askForMediaAccess.mock.calls.map(([kind]: unknown[]) => `ask ${kind}`),
  ...isTrustedAccessibilityClient.mock.calls.filter(([p]) => p).map(() => 'ask accessibility'),
  ...openExternal.mock.calls.map(([url]: unknown[]) => url)
]

beforeEach(() => {
  vi.clearAllMocks()
  mac.status = { microphone: 'granted', screen: 'granted' }
  mac.trusted = true
})
afterAll(() => {
  Object.defineProperty(process, 'platform', { value: mac.platform })
})

describe('requestMacPermission', () => {
  it('asks macOS for a microphone that is not determined', async () => {
    mac.status['microphone'] = 'not-determined'
    await requestMacPermission('microphone')
    expect(seen()).toEqual(['ask microphone'])
  })

  it('opens the pane for a denied microphone', async () => {
    for (const status of ['denied', 'restricted']) {
      openExternal.mockClear()
      mac.status['microphone'] = status
      await requestMacPermission('microphone')
      expect(seen(), status).toEqual([page('Microphone')])
    }
  })

  it('shows the Accessibility prompt and opens the pane when it is off', async () => {
    mac.trusted = false
    await requestMacPermission('accessibility')
    expect(seen()).toEqual(['ask accessibility', page('Accessibility')])
  })

  it('opens the pane for a permission that is on', async () => {
    await requestMacPermission('microphone')
    await requestMacPermission('accessibility')
    expect(seen()).toEqual([page('Microphone'), page('Accessibility')])
  })

  it('opens the pane for Screen Recording', async () => {
    for (const status of ['not-determined', 'denied', 'granted']) {
      openExternal.mockClear()
      mac.status['screen'] = status
      await requestMacPermission('screen')
      expect(seen(), status).toEqual([page('ScreenCapture')])
    }
  })

  it('does nothing off macOS', async () => {
    mac.status = { microphone: 'not-determined', screen: 'denied' }
    mac.trusted = false
    vi.resetModules()
    Object.defineProperty(process, 'platform', { value: 'linux' })
    try {
      const linux = await import('../src/main/mac-permissions')
      for (const pane of ['microphone', 'screen', 'accessibility', 'inputMonitoring'] as MacPane[])
        await linux.requestMacPermission(pane)
      expect(linux.permissions()).toEqual({
        screen: 'granted',
        accessibility: true,
        microphone: 'granted'
      })
    } finally {
      Object.defineProperty(process, 'platform', { value: 'darwin' })
    }
    expect(seen()).toEqual([])
  })
})

describe('the Mac permission channels of Settings', () => {
  const call = (channel: string, arg?: unknown, sender: unknown = settings): unknown =>
    handlers.get(channel)!({ sender }, arg)

  it('gives the states and never shows a prompt for them', () => {
    mac.status['microphone'] = 'not-determined'
    mac.trusted = false
    expect(call(IPC.macPermissions)).toEqual({
      screen: 'granted',
      accessibility: false,
      microphone: 'not-determined'
    })
    expect(seen()).toEqual([])
  })

  it('passes a known pane on', async () => {
    await call(IPC.macRequest, 'screen')
    expect(seen()).toEqual([page('ScreenCapture')])
  })

  it('refuses an unknown pane before it does anything', () => {
    for (const bad of ['camera', 'toString', '', ['screen'], { pane: 'screen' }, null, undefined])
      expect(() => call(IPC.macRequest, bad), String(bad)).toThrow('bad pane')
    expect(seen()).toEqual([])
  })

  it('refuses another window', () => {
    expect(() => call(IPC.macPermissions, undefined, {})).toThrow('forbidden')
    expect(() => call(IPC.macRequest, 'screen', {})).toThrow('forbidden')
    expect(seen()).toEqual([])
  })
})
