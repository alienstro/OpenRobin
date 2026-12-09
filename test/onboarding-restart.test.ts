/**
 * Issue 44: on macOS the tour asks for the restart one time, at the end, after the Demo step
 * (ADR 0012). A restart in the middle of the tour loses users.
 */
import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { en } from '../src/shared/locales/en'
import { fil } from '../src/shared/locales/fil'
import { DEFAULT_SETTINGS, normalizeSettings, type Settings } from '../src/shared/settings'
import type { KeyTestResult, OnboardingSnapshot } from '../src/shared/ipc'

const m = vi.hoisted(() => ({
  screen: 'denied',
  settings: {} as Record<string, unknown>,
  saves: [] as Record<string, unknown>[],
  calls: [] as string[],
  handlers: new Map<string, (...a: unknown[]) => unknown>(),
  listeners: new Map<string, (...a: unknown[]) => unknown>(),
  appEvents: new Map<string, () => void>(),
  win: null as null | { events: Map<string, () => void>; hide: () => void },
  dialogResponse: 1,
  captureFails: true,
  captureArgs: [] as unknown[][],
  askText: vi.fn(async () => true),
  showMessageBox: vi.fn()
}))

vi.mock('electron', () => {
  class BrowserWindow {
    events = new Map<string, () => void>()
    webContents = {
      send: () => undefined,
      setWindowOpenHandler: () => undefined,
      on: () => undefined
    }
    constructor() {
      m.win = this
    }
    isDestroyed = (): boolean => false
    on(e: string, fn: () => void): void {
      this.events.set(e, fn)
    }
    once = (): void => undefined
    removeMenu = (): void => undefined
    loadFile = async (): Promise<void> => undefined
    loadURL = async (): Promise<void> => undefined
    show = (): void => undefined
    focus = (): void => undefined
    hide = (): void => void m.calls.push('hide')
    close = (): void => void m.calls.push('close')
  }
  return {
    BrowserWindow,
    app: {
      isPackaged: true,
      getPath: () => '/tmp/openrobin-test',
      on: (e: string, fn: () => void) => m.appEvents.set(e, fn),
      relaunch: () => void m.calls.push('relaunch'),
      quit: () => void m.calls.push('quit')
    },
    dialog: { showMessageBox: m.showMessageBox },
    ipcMain: {
      handle: (c: string, fn: (...a: unknown[]) => unknown) => m.handlers.set(c, fn),
      on: (c: string, fn: (...a: unknown[]) => unknown) => m.listeners.set(c, fn)
    },
    nativeImage: { createFromPath: () => ({}) },
    screen: { getPrimaryDisplay: () => ({ workAreaSize: { width: 1440, height: 900 } }) },
    systemPreferences: {}
  }
})
vi.mock('../src/main/app-drag', () => ({ draggableApp: () => null, startAppDrag: () => false }))
vi.mock('../src/main/capture', () => ({
  captureForModel: async (...a: unknown[]) => {
    m.captureArgs.push(a)
    if (m.captureFails) throw new Error('OpenRobin has no Screen Recording permission.')
    return { screens: [{ sent: { width: 1280, height: 800 } }], ms: 12 }
  }
}))
vi.mock('../src/main/cursor', () => ({ getLastPointer: () => null }))
vi.mock('../src/main/hotkey', () => ({
  configurePortalShortcuts: async () => false,
  listPortalShortcuts: async () => []
}))
vi.mock('../src/main/keystore', () => ({
  keyStatus: () => ({ source: 'stored', backend: 'file', canStore: true })
}))
vi.mock('../src/main/mac-permissions', () => ({
  hasAccessibility: () => true,
  openPane: async () => undefined,
  permissions: () => ({ screen: m.screen, accessibility: true, microphone: 'granted' }),
  screenStatus: () => m.screen
}))
vi.mock('../src/main/key-trigger', () => ({
  applyTypedTrigger: async () => '',
  typedStatus: () => ''
}))
vi.mock('../src/main/loop', () => ({ askText: m.askText }))
vi.mock('../src/main/log', () => ({ log: () => undefined }))
vi.mock('../src/main/overlay', () => ({ allowMicFor: () => undefined }))
vi.mock('../src/main/settings-store', () => ({
  getSettings: () => m.settings,
  saveSettings: async (next: Record<string, unknown>) => {
    m.calls.push('save')
    m.saves.push(next)
    m.settings = next
    return next
  }
}))
vi.mock('../src/main/settings-window', () => ({
  getHotkeyLabel: () => 'Ctrl+Option',
  getHotkeyStatus: () => '',
  getHotkeyToggle: () => false,
  trustWindow: () => undefined
}))

const realPlatform = process.platform
const setPlatform = (p: string): void => {
  Object.defineProperty(process, 'platform', { value: p, configurable: true })
}

/** Start a new app process: the main module reads the Screen Recording state at start. */
async function start(
  opts: { platform?: string; screen?: string; settings?: Partial<Settings> } = {}
): Promise<void> {
  setPlatform(opts.platform ?? 'darwin')
  m.screen = opts.screen ?? 'denied'
  m.settings = { ...DEFAULT_SETTINGS, ...opts.settings }
  m.handlers.clear()
  m.listeners.clear()
  m.appEvents.clear()
  vi.resetModules()
  const mod = await import('../src/main/onboarding')
  mod.registerOnboardingIpc()
  mod.openOnboarding()
  m.saves.length = 0
  m.calls.length = 0
  m.captureArgs.length = 0
}

const sender = (): { sender: unknown } => ({
  sender: (m.win as unknown as { webContents: unknown }).webContents
})
const invoke = (c: string, arg?: unknown): unknown => m.handlers.get(c)!(sender(), arg)
const send = (c: string, arg?: unknown): unknown => m.listeners.get(c)!(sender(), arg)
const snapshot = (): OnboardingSnapshot => invoke('onboard:get') as OnboardingSnapshot
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

beforeEach(() => {
  m.askText.mockClear()
  m.showMessageBox.mockReset()
  m.showMessageBox.mockImplementation(async () => ({ response: m.dialogResponse }))
  m.dialogResponse = 1
  m.captureFails = true
  return () => setPlatform(realPlatform)
})

describe('the restart rule', () => {
  it('asks for the restart at the end when Screen Recording was off at the start of a Mac app', async () => {
    await start({ screen: 'denied' })
    expect(snapshot().restartAtEnd).toBe(true)
  })

  it('asks for no restart when Screen Recording was already on before the tour', async () => {
    await start({ screen: 'granted' })
    expect(snapshot().restartAtEnd).toBe(false)
  })

  it('asks for no restart on Linux', async () => {
    await start({ platform: 'linux', screen: 'granted' })
    expect(snapshot().restartAtEnd).toBe(false)
  })
})

describe('the end of the tour', () => {
  it('saves the tour as done, then starts OpenRobin again, after Finish on the Demo step', async () => {
    await start()
    send('onboard:step', 5)
    send('onboard:finish', false)
    await settle()
    expect(m.settings['onboardingDone']).toBe(true)
    expect(m.calls).toEqual(expect.arrayContaining(['save', 'relaunch', 'quit']))
    expect(m.calls.indexOf('save')).toBeLessThan(m.calls.indexOf('relaunch'))
    expect(m.showMessageBox).not.toHaveBeenCalled()
  })

  it('does not restart after Finish when Screen Recording was already on', async () => {
    await start({ screen: 'granted' })
    send('onboard:step', 5)
    send('onboard:finish', false)
    await settle()
    expect(m.settings['onboardingDone']).toBe(true)
    expect(m.calls).not.toContain('relaunch')
  })

  it('does not restart on Linux, and keeps the tour flow as before', async () => {
    await start({ platform: 'linux', screen: 'granted' })
    for (const n of [0, 1, 2, 3, 4, 5]) send('onboard:step', n)
    expect(m.saves).toEqual([])
    send('onboard:finish', false)
    await settle()
    expect(m.settings['onboardingDone']).toBe(true)
    expect(m.calls).not.toContain('relaunch')
  })
})

describe('a skip after the Screen step', () => {
  it('shows one short notice to start OpenRobin again', async () => {
    await start()
    send('onboard:step', 2)
    send('onboard:step', 3)
    send('onboard:finish', true)
    await settle()
    expect(m.settings['onboardingDone']).toBe(true)
    expect(m.showMessageBox).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(m.showMessageBox.mock.calls[0])).toContain(en['onboarding.restartTitle'])
    expect(m.calls).not.toContain('relaunch')
  })

  it('starts OpenRobin again when the user clicks "Restart now" in the notice', async () => {
    m.dialogResponse = 0
    await start()
    send('onboard:step', 3)
    send('onboard:finish', true)
    await settle()
    expect(m.calls).toEqual(expect.arrayContaining(['relaunch', 'quit']))
  })

  it('shows the notice one time when the user closes the window', async () => {
    await start()
    send('onboard:step', 3)
    m.win!.events.get('close')!()
    await settle()
    expect(m.settings['onboardingDone']).toBe(true)
    expect(m.showMessageBox).toHaveBeenCalledTimes(1)
  })

  it('shows one notice when a held Escape key sends the skip again and again', async () => {
    await start()
    send('onboard:step', 3)
    for (let i = 0; i < 5; i++) send('onboard:finish', true)
    await settle()
    expect(m.showMessageBox).toHaveBeenCalledTimes(1)
  })

  it('shows no notice for a skip before the Screen step', async () => {
    await start()
    send('onboard:step', 1)
    send('onboard:finish', true)
    await settle()
    expect(m.showMessageBox).not.toHaveBeenCalled()
  })
})

describe('"Quit & Reopen" in the middle of the tour', () => {
  it('keeps the tour open for the next start, at the step after Screen', async () => {
    await start()
    send('onboard:step', 2)
    await settle()
    // macOS quits the app: Electron emits before-quit, and the window can close after it.
    m.appEvents.get('before-quit')!()
    m.win!.events.get('close')?.()
    await settle()
    expect(m.settings['onboardingDone']).toBe(false)
    expect(m.settings['onboardingResume']).toBe(2)
    expect(m.showMessageBox).not.toHaveBeenCalled()

    await start({ screen: 'granted', settings: m.settings })
    expect(snapshot().startStep).toBe(3)
    expect(snapshot().restartAtEnd).toBe(false)
  })

  it('shows the Screen step again when Screen Recording is still off after the restart', async () => {
    await start({ settings: { onboardingResume: 2 } })
    expect(snapshot().startStep).toBe(2)
  })

  it('starts the tour that the tray opens again at step 1', async () => {
    await start({ settings: { onboardingDone: true, onboardingResume: 4 } })
    expect(snapshot().startStep).toBe(0)
  })

  it('clears the saved step when the tour ends', async () => {
    await start({ screen: 'granted', settings: { onboardingResume: 3 } })
    send('onboard:finish', false)
    await settle()
    expect(m.settings['onboardingResume']).toBe(0)
  })
})

describe('the tests in the tour before the restart', () => {
  it('the Demo step says "restart to finish the setup" and takes no screenshot', async () => {
    await start()
    await expect(invoke('onboard:demo')).resolves.toBe('restart')
    expect(m.askText).not.toHaveBeenCalled()
    expect(m.calls).not.toContain('hide')
  })

  it('the Demo step runs when Screen Recording is on', async () => {
    await start({ screen: 'granted' })
    await expect(invoke('onboard:demo')).resolves.toBe('ok')
    expect(m.askText).toHaveBeenCalledTimes(1)
  })

  it('the Screen step test asks for no restart and opens no system dialog', async () => {
    await start()
    const r = (await invoke('onboard:capture')) as KeyTestResult
    expect(r).toEqual({ ok: false, message: en['onboarding.screenAfterRestart'] })
    expect(m.captureArgs[0]?.[2]).toBe(false)
  })
})

describe('the saved tour step', () => {
  it('keeps only a step number of the tour', () => {
    expect(normalizeSettings({}).onboardingResume).toBe(0)
    expect(normalizeSettings({ onboardingResume: 3 }).onboardingResume).toBe(3)
    expect(normalizeSettings({ onboardingResume: 9 }).onboardingResume).toBe(0)
    expect(normalizeSettings({ onboardingResume: 2.5 }).onboardingResume).toBe(0)
    expect(normalizeSettings({ onboardingResume: '3' }).onboardingResume).toBe(0)
  })
})

describe('the page of the tour', () => {
  const ts = readFileSync('src/renderer/onboarding.ts', 'utf8')

  it('opens at the step that the main process gives', () => {
    expect(ts).toMatch(/show\(snap\.startStep\)/)
  })

  it('names the last button "Restart OpenRobin" when the tour ends with a restart', () => {
    expect(ts).toMatch(/'onboarding\.finishRestart'/)
    expect(en['onboarding.finishRestart']).toBe('Restart OpenRobin')
  })

  it('shows "restart to finish the setup" when the demo cannot take a screenshot yet', () => {
    expect(ts).toMatch(/'restart'[\s\S]{0,80}'onboarding\.restartToFinish'/)
    expect(en['onboarding.restartToFinish']).toMatch(/restart OpenRobin to finish the setup/i)
  })
})

describe('the texts of the Screen step', () => {
  const NOW = ['onboarding.screenHelpMac', 'onboarding.macScreenOff'] as const

  it('do not tell the user to start OpenRobin again in the middle of the tour', () => {
    for (const k of NOW) {
      expect(en[k], k).not.toMatch(/start OpenRobin again/)
      expect(en[k], k).toMatch(/end of the tour/)
      expect(fil[k], k).not.toMatch(/simulan ulit ang OpenRobin/)
      expect(fil[k], k).toMatch(/dulo ng tour/)
    }
  })

  it('has each new text in Filipino', () => {
    for (const k of [
      'onboarding.finishRestart',
      'onboarding.restartNote',
      'onboarding.restartToFinish',
      'onboarding.screenAfterRestart',
      'onboarding.restartTitle',
      'onboarding.restartDetail'
    ] as const) {
      expect(fil[k]?.trim(), k).toBeTruthy()
    }
  })
})
