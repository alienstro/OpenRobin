/** The drag of OpenRobin.app from the tour into the macOS Screen Recording list (ADR 0005). */
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { en } from '../src/shared/locales/en'
import { fil } from '../src/shared/locales/fil'
import type { MacPermissions, OnboardingSnapshot } from '../src/shared/ipc'

const openExternal = vi.fn(async () => undefined)
const showMessageBox = vi.fn(async () => ({ response: 0 }))
vi.mock('electron', () => ({
  dialog: { showMessageBox },
  shell: { openExternal },
  systemPreferences: {}
}))
vi.mock('../src/main/log', () => ({ log: () => undefined }))

const { appBundlePath, draggableApp, startAppDrag } = await import('../src/main/app-drag')
const { openPane, promptScreenAccess } = await import('../src/main/mac-permissions')

const EXEC = '/Applications/OpenRobin.app/Contents/MacOS/OpenRobin'
const BUNDLE = '/Applications/OpenRobin.app'
const SCREEN_PANE = 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture'
const icon = { isEmpty: () => false }

describe('the .app path', () => {
  it('is three levels above the executable', () => {
    expect(appBundlePath(EXEC)).toBe(BUNDLE)
    expect(appBundlePath('/Users/a b/My Apps/OpenRobin.app/Contents/MacOS/OpenRobin')).toBe(
      '/Users/a b/My Apps/OpenRobin.app'
    )
  })
  it('is null when the executable is not in an .app', () => {
    expect(appBundlePath('/usr/lib/electron/electron')).toBeNull()
  })
  it('exists only for a packaged Mac app', () => {
    expect(draggableApp({ platform: 'darwin', packaged: true, execPath: EXEC })).toBe(BUNDLE)
    expect(draggableApp({ platform: 'darwin', packaged: false, execPath: EXEC })).toBeNull()
    expect(draggableApp({ platform: 'linux', packaged: true, execPath: EXEC })).toBeNull()
  })
})

describe('startAppDrag', () => {
  it('drags the .app file with an icon', () => {
    const start = vi.fn()
    expect(startAppDrag(BUNDLE, () => icon, start)).toBe(true)
    expect(start).toHaveBeenCalledWith({ file: BUNDLE, icon })
  })
  it('reports a failure with no .app, an empty icon or an error', () => {
    const start = vi.fn()
    expect(startAppDrag(null, () => icon, start)).toBe(false)
    expect(startAppDrag(BUNDLE, () => ({ isEmpty: () => true }), start)).toBe(false)
    expect(start).not.toHaveBeenCalled()
    start.mockImplementation(() => {
      throw new Error('no drag')
    })
    expect(startAppDrag(BUNDLE, () => icon, start)).toBe(false)
  })
})

describe('the Screen Recording pane', () => {
  it('opens from the tour button', async () => {
    await openPane('screen')
    expect(openExternal).toHaveBeenLastCalledWith(SCREEN_PANE)
  })
  it('opens from "Open Settings" of the permission dialog', async () => {
    openExternal.mockClear()
    await promptScreenAccess()
    expect(showMessageBox).toHaveBeenCalled()
    expect(openExternal).toHaveBeenCalledWith(SCREEN_PANE)
  })
})

// ---- the tour page, with a small fake DOM ----

const html = readFileSync('src/renderer/onboarding.html', 'utf8')
const css = readFileSync('src/renderer/onboarding.css', 'utf8')
const section = (id: string): string =>
  new RegExp(`<section[^>]*id="${id}"[\\s\\S]*?</section>`).exec(html)?.[0] ?? ''

type Handler = (e: { preventDefault(): void }) => unknown

class FakeElement {
  hidden = false
  disabled = false
  textContent = ''
  className = ''
  value = ''
  style: Record<string, string> = {}
  children: FakeElement[] = []
  handlers: Record<string, Handler> = {}
  addEventListener(type: string, fn: Handler): void {
    this.handlers[type] = fn
  }
  async fire(type: string): Promise<ReturnType<typeof vi.fn>> {
    const preventDefault = vi.fn()
    await this.handlers[type]?.({ preventDefault })
    return preventDefault
  }
  replaceChildren(...c: FakeElement[]): void {
    this.children = c
  }
  append(): void {}
  appendChild(): void {}
  querySelector(): FakeElement {
    return new FakeElement()
  }
  querySelectorAll(): FakeElement[] {
    return []
  }
  getAttribute(): null {
    return null
  }
  setAttribute(): void {}
  removeAttribute(): void {}
  focus(): void {}
}

const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

async function tour(o: {
  platform?: string
  wayland?: boolean
  appDrag?: boolean
  screen?: string
  accessibility?: boolean
  locale?: string
  drag?: () => Promise<boolean>
}) {
  const elements = new Map<string, FakeElement>()
  const $ = (id: string): FakeElement => {
    let el = elements.get(id)
    if (!el) {
      el = new FakeElement()
      // The first state of `hidden` comes from the markup.
      const tag = new RegExp(`<[^>]*\\sid="${id}"[^>]*>`).exec(html)?.[0] ?? ''
      el.hidden = /\shidden[\s/>]/.test(tag)
      // The progress list holds one item for each step.
      if (id === 'progress') el.children = Array.from({ length: 6 }, () => new FakeElement())
      elements.set(id, el)
    }
    return el
  }
  const windowHandlers: Record<string, () => void> = {}
  const perms: MacPermissions = {
    screen: o.screen ?? 'denied',
    accessibility: o.accessibility ?? true,
    microphone: 'granted'
  }
  const snapshot: Partial<OnboardingSnapshot> = {
    platform: o.platform ?? 'darwin',
    wayland: o.wayland ?? false,
    appDrag: o.appDrag ?? true,
    key: { source: 'none', backend: '', canStore: true }
  }
  const api = {
    get: async () => snapshot,
    macPermissions: async () => ({ ...perms }),
    openMacPane: vi.fn(async () => undefined),
    testCapture: async () => ({ ok: true, message: 'Captured 1 screen.' }),
    startAppDrag: vi.fn(o.drag ?? (async () => true)),
    setStep: () => undefined,
    onPtt: () => undefined,
    finish: vi.fn()
  }
  vi.stubGlobal('document', {
    getElementById: $,
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: () => new FakeElement(),
    createTextNode: () => new FakeElement(),
    addEventListener: () => undefined,
    documentElement: {}
  })
  vi.stubGlobal('window', {
    openrobinOnboarding: api,
    openrobinLocale: o.locale ?? 'en',
    addEventListener: (type: string, fn: () => void) => (windowHandlers[type] = fn),
    clearInterval: () => undefined
  })
  vi.resetModules()
  // A path in a variable: the Node typecheck must not read the DOM code of the page.
  const page: string = '../src/renderer/onboarding'
  await import(/* @vite-ignore */ page)
  await settle()
  const focus = async (): Promise<void> => {
    windowHandlers['focus']?.()
    await settle()
  }
  return { $, api, perms, focus }
}

afterEach(() => vi.unstubAllGlobals())

describe('the drag icon on the screen step', () => {
  it('shows while Screen Recording is not granted on a packaged Mac app', async () => {
    for (const screen of ['denied', 'restricted', 'not-determined']) {
      const { $ } = await tour({ screen })
      expect($('app-drag').hidden, screen).toBe(false)
    }
  })

  it('starts the drag of the app, and keeps the off message', async () => {
    const { $, api } = await tour({})
    const preventDefault = await $('app-drag').fire('dragstart')
    expect(preventDefault).toHaveBeenCalled()
    expect(api.startAppDrag).toHaveBeenCalledTimes(1)
    expect(api.finish).not.toHaveBeenCalled()
    expect($('screen-status').textContent).toBe(en['onboarding.macScreenOff'])
  })

  it('is hidden when Screen Recording is on, and the capture test still reports', async () => {
    const { $ } = await tour({ screen: 'granted' })
    expect($('app-drag').hidden).toBe(true)
    await $('test-screen').fire('click')
    expect($('screen-status').textContent).toBe('Captured 1 screen.')
  })

  it('is hidden in an unpackaged run, and the settings button still opens the pane', async () => {
    const { $, api } = await tour({ appDrag: false })
    expect($('app-drag').hidden).toBe(true)
    expect($('mac-screen').hidden).toBe(false)
    await $('open-screen-pane').fire('click')
    expect(api.openMacPane).toHaveBeenCalledWith('screen')
  })

  it('is hidden on Linux, and the help text keeps the KDE sentence', async () => {
    const { $ } = await tour({ platform: 'linux', wayland: true, appDrag: false })
    expect($('mac-screen').hidden).toBe(true)
    expect($('app-drag').hidden).toBe(true)
    expect($('screen-help').textContent).toContain('On KDE no prompt appears.')
  })

  it('reports a drag that does not start', async () => {
    const failures = [
      async () => false,
      async () => {
        throw new Error('forbidden')
      }
    ]
    for (const drag of failures) {
      const { $ } = await tour({ drag })
      await $('app-drag').fire('dragstart')
      await settle()
      expect($('screen-status').textContent).toBe(
        'OpenRobin could not start the drag. Use Open Screen Recording settings.'
      )
      expect($('screen-status').className).toBe('status bad')
    }
  })

  it('keeps the off message after the switch changes, until a new launch', async () => {
    const { $, perms, focus } = await tour({})
    await focus()
    expect($('screen-status').textContent).toBe(en['onboarding.macScreenOff'])
    perms.screen = 'granted'
    await focus()
    expect($('screen-status').textContent).toBe(en['onboarding.macScreenOff'])
    expect($('app-drag').hidden).toBe(true)
  })

  it('is in the screen and shortcut steps only, hidden at first', () => {
    expect(html.match(/id="app-drag"/g)).toHaveLength(1)
    expect(section('step-screen')).toContain('id="app-drag"')
    expect(section('step-keys')).toContain('id="app-drag-access"')
    expect(section('step-mic')).not.toContain('app-drag')
    expect(section('step-screen')).not.toContain('app-drag-access')
    // A `display` rule wins over the `hidden` attribute without this rule.
    expect(css).toMatch(/\.app-drag\[hidden\]\s*{\s*display: none;/)
  })

  it('reports a failed drag in Filipino when the language is Filipino', async () => {
    const { $ } = await tour({ locale: 'fil', drag: async () => false })
    await $('app-drag').fire('dragstart')
    await settle()
    expect($('screen-status').textContent).toBe(fil['onboarding.dragFailed'])
  })

  it('has an English and a Filipino instruction', () => {
    expect(section('step-screen')).toContain('data-i18n="onboarding.dragIntoList"')
    expect(en['onboarding.dragIntoList']).toBe('Drag OpenRobin into the Screen Recording list.')
    expect(fil['onboarding.dragIntoList']).toBe(
      'I-drag ang OpenRobin sa listahan ng Screen Recording.'
    )
    expect(fil['onboarding.dragFailed']).toContain('Buksan ang Screen Recording settings')
    expect(fil['onboarding.openScreenRecordingSettings']).toBe(
      'Buksan ang Screen Recording settings'
    )
  })
})

describe('the drag icon on the shortcut step', () => {
  it('shows while Accessibility is off on a packaged Mac app', async () => {
    const { $ } = await tour({ accessibility: false })
    expect($('app-drag-access').hidden).toBe(false)
    expect($('access-status').textContent).toBe(en['onboarding.accessOff'])
  })

  it('is hidden when Accessibility is on, in an unpackaged run and on Linux', async () => {
    for (const o of [
      { accessibility: true },
      { accessibility: false, appDrag: false },
      { platform: 'linux', appDrag: false }
    ]) {
      const { $ } = await tour(o)
      expect($('app-drag-access').hidden, JSON.stringify(o)).toBe(true)
    }
  })

  it('starts the same app drag, and the settings button still opens the pane', async () => {
    const { $, api } = await tour({ accessibility: false })
    const preventDefault = await $('app-drag-access').fire('dragstart')
    expect(preventDefault).toHaveBeenCalled()
    expect(api.startAppDrag).toHaveBeenCalledTimes(1)
    await $('open-access-pane').fire('click')
    expect(api.openMacPane).toHaveBeenCalledWith('accessibility')
  })

  it('hides after Accessibility turns on', async () => {
    const { $, perms, focus } = await tour({ accessibility: false })
    perms.accessibility = true
    await focus()
    expect($('app-drag-access').hidden).toBe(true)
    expect($('access-status').textContent).toBe(en['onboarding.accessOn'])
  })

  it('reports a drag that does not start in its own status line', async () => {
    for (const [locale, msg] of [
      ['en', en],
      ['fil', fil]
    ] as const) {
      const { $ } = await tour({ accessibility: false, locale, drag: async () => false })
      await $('app-drag-access').fire('dragstart')
      await settle()
      expect($('access-status').textContent).toBe(msg['onboarding.dragFailedAccess'])
      expect($('screen-status').textContent).toBe(msg['onboarding.macScreenOff'])
    }
    expect(fil['onboarding.dragFailedAccess']).toContain(
      fil['onboarding.openAccessibilitySettings']
    )
  })

  it('has an English and a Filipino instruction', () => {
    expect(section('step-keys')).toContain('data-i18n="onboarding.dragIntoAccessList"')
    expect(en['onboarding.dragIntoAccessList']).toBe('Drag OpenRobin into the Accessibility list.')
    expect(fil['onboarding.dragIntoAccessList']).toBe(
      'I-drag ang OpenRobin sa listahan ng Accessibility.'
    )
  })
})
