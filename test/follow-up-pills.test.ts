import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The user closes the follow-up pills, or turns them off, from the pills (issue 51).
const handlers = new Map<string, (...a: unknown[]) => unknown>()
const wins: Array<{ opts: Record<string, unknown>; destroyed: boolean; sent: unknown[] }> = []
vi.mock('electron', () => ({
  ipcMain: { on: (ch: string, fn: (...a: unknown[]) => unknown) => handlers.set(ch, fn) },
  screen: { getAllDisplays: () => [{ bounds: { x: 0, y: 0, width: 1920, height: 1080 } }] },
  BrowserWindow: class {
    destroyed = false
    sent: unknown[] = []
    webContents = {
      setWindowOpenHandler: () => undefined,
      on: () => undefined,
      // The page "loads" at once: the init goes out.
      once: (_ev: string, fn: () => void) => fn(),
      send: (_ch: string, init: unknown) => this.sent.push(init)
    }
    constructor(public opts: Record<string, unknown>) {
      wins.push(this)
    }
    on(): void {}
    once(): void {}
    setAlwaysOnTop(): void {}
    setVisibleOnAllWorkspaces(): void {}
    loadFile(): Promise<void> {
      return Promise.resolve()
    }
    loadURL(): Promise<void> {
      return Promise.resolve()
    }
    destroy(): void {
      this.destroyed = true
    }
    isDestroyed(): boolean {
      return this.destroyed
    }
  }
}))
vi.mock('../src/main/cursor', () => ({
  fixedCorner: () => ({ x: 100, y: 100 }),
  getLastPointer: () => ({ x: 100, y: 100 }),
  setPanelPlacement: () => undefined
}))
vi.mock('../src/main/log', () => ({ log: () => undefined }))

const { IPC } = await import('../src/shared/ipc')
const panel = await import('../src/main/panel')
const { en } = await import('../src/shared/locales/en')
const { fil } = await import('../src/shared/locales/fil')

const deps = {
  onAsk: vi.fn(),
  onWalk: vi.fn(),
  onDismiss: vi.fn(),
  onAgent: vi.fn(),
  onHideSuggestions: vi.fn(),
  onAlwaysAllow: vi.fn(),
  onFollowUp: vi.fn()
}
panel.initPanel(deps)

const last = (): (typeof wins)[number] => wins[wins.length - 1]!
/** Send an IPC message as the page of the panel window (or as another page). */
const fromPanel = (ch: string, ...args: unknown[]): unknown =>
  handlers.get(ch)!({ sender: panel.getPanelWindow()?.webContents ?? {} }, ...args)

beforeEach(() => {
  for (const f of Object.values(deps)) f.mockClear()
})
afterEach(() => {
  panel.closePanel()
  vi.useRealTimers()
})

describe('follow-up pills window', () => {
  it('does not take the keyboard focus', () => {
    panel.showPills(['How do I undo that?'])
    expect(last().opts.focusable).toBe(false)
  })

  it('has room for the close row under the pills', () => {
    panel.showPills(['a', 'b', 'c'])
    // 12px pad and 44px for each pill, as before, plus the row of the two controls.
    expect(last().opts.height).toBeGreaterThanOrEqual(12 + 3 * 44 + 32)
  })

  it('the × closes the pills at once', () => {
    panel.showPills(['a'])
    const w = last()
    fromPanel(IPC.panelClose)
    expect(w.destroyed).toBe(true)
    expect(panel.pillsShown()).toBe(false)
  })

  it('new pills show after a ×', () => {
    panel.showPills(['a'])
    fromPanel(IPC.panelClose)
    panel.showPills(['b'])
    expect(panel.pillsShown()).toBe(true)
    expect(last().destroyed).toBe(false)
  })

  it('"Don\'t show these" closes the pills and turns them off', () => {
    panel.showPills(['a'])
    const w = last()
    fromPanel(IPC.panelHideSuggestions)
    expect(w.destroyed).toBe(true)
    expect(deps.onHideSuggestions).toHaveBeenCalledOnce()
  })

  it('"Don\'t show these" from another page, or from another card, does nothing', () => {
    panel.showPills(['a'])
    handlers.get(IPC.panelHideSuggestions)!({ sender: {} })
    expect(panel.pillsShown()).toBe(true)
    panel.openAskBox()
    fromPanel(IPC.panelHideSuggestions)
    expect(deps.onHideSuggestions).not.toHaveBeenCalled()
  })

  it('the morning ideas do not offer "Don\'t show these": another setting owns them', () => {
    panel.showPills(['a'])
    expect(last().sent[0]).toMatchObject({ mode: 'pills', followUp: true })
    panel.showPills(['a'], false)
    expect(last().sent[0]).toMatchObject({ mode: 'pills', followUp: false })
    fromPanel(IPC.panelHideSuggestions)
    expect(deps.onHideSuggestions).not.toHaveBeenCalled()
  })

  it('a click on a pill still asks that question, as text of the model (ADR 0021)', () => {
    panel.showPills(['Where does it save?'])
    fromPanel(IPC.panelAsk, 'Where does it save?')
    expect(deps.onAsk).toHaveBeenCalledWith('Where does it save?', false)
  })

  it('the ask box marks its text as typed by the user (ADR 0021)', () => {
    panel.openAskBox()
    fromPanel(IPC.panelAsk, 'next tab')
    expect(deps.onAsk).toHaveBeenCalledWith('next tab', true)
  })

  it('the pills still close after 60 seconds', () => {
    vi.useFakeTimers()
    panel.showPills(['a'])
    vi.advanceTimersByTime(59_999)
    expect(panel.pillsShown()).toBe(true)
    vi.advanceTimersByTime(1)
    expect(panel.pillsShown()).toBe(false)
  })
})

describe('follow-up pills page', () => {
  const html = readFileSync('src/renderer/panel.html', 'utf8')
  const ts = readFileSync('src/renderer/panel.ts', 'utf8')
  const block = /<div id="pills"[\s\S]*?<\/div>\s*<\/div>/.exec(html)?.[0] ?? ''

  it('has a × with a label and a "Don\'t show these" button in their own row', () => {
    expect(block).toMatch(/<div id="pill-list"/)
    expect(block).toMatch(/<button\s+id="pills-close"[^>]*data-i18n-aria-label="panel.close"/)
    expect(block).toMatch(/<button\s+id="pills-off"[^>]*data-i18n="panel.hidePills"/)
  })

  it('the × closes, "Don\'t show these" turns the pills off, only on follow-up pills', () => {
    expect(ts).toMatch(/pillsOff\.hidden = !followUp/)
    expect(ts).toMatch(/'pills-close'[\s\S]{0,120}openrobinPanel\.close\(\)/)
    expect(ts).toMatch(
      /pillsOff\.addEventListener\('click', \(\) => window\.openrobinPanel\.hideSuggestions\(\)\)/
    )
  })

  it('both languages have the texts', () => {
    expect(en['panel.close']).toBe('Close')
    expect(en['panel.hidePills']).toBe("Don't show these")
    expect(fil['panel.close']).not.toBe(en['panel.close'])
    expect(fil['panel.hidePills']).not.toBe(en['panel.hidePills'])
  })
})

describe('settings window', () => {
  it('an open Settings window shows the new value of the pills setting', () => {
    const ts = readFileSync('src/renderer/settings.ts', 'utf8')
    expect(ts).toMatch(
      /onChanged\(\(s\)[\s\S]{0,120}\$<HTMLInputElement>\('suggestions'\)\.checked = s\.showSuggestions/
    )
  })
})

describe('result card (ADR 0029)', () => {
  const show = (): void => panel.showResultCard('The cheapest one costs 100.', ['Open it'])

  it('stays open until the user closes it, and takes no focus', () => {
    vi.useFakeTimers()
    show()
    expect(last().opts.focusable).toBe(false)
    vi.advanceTimersByTime(10 * 60_000)
    expect(last().destroyed).toBe(false)
    fromPanel(IPC.panelClose)
    expect(last().destroyed).toBe(true)
  })

  it('sends the answer and the next requests to the page', () => {
    show()
    expect(last().sent[0]).toMatchObject({
      mode: 'result',
      result: 'The cheapest one costs 100.',
      suggestions: ['Open it']
    })
  })

  it('a next request is text of the model, never a direct command (ADR 0021)', () => {
    show()
    fromPanel(IPC.panelAsk, 'Open it')
    expect(deps.onAsk).toHaveBeenCalledWith('Open it', false)
  })

  it('opens the question box only from this card', () => {
    panel.showPills(['a'])
    fromPanel(IPC.panelFollowUp)
    expect(deps.onFollowUp).not.toHaveBeenCalled()
    show()
    handlers.get(IPC.panelFollowUp)!({ sender: {} })
    expect(deps.onFollowUp).not.toHaveBeenCalled()
    fromPanel(IPC.panelFollowUp)
    expect(deps.onFollowUp).toHaveBeenCalledOnce()
  })

  it('a new question closes it, and no other card', () => {
    show()
    panel.closeResultCard()
    expect(last().destroyed).toBe(true)
    panel.showPills(['a'])
    panel.closeResultCard()
    expect(last().destroyed).toBe(false)
  })
})

describe('Always allow on the approval prompt (ADR 0030)', () => {
  const card = { task: 'x', step: 1, maxSteps: 9, line: '', hint: '' }

  it('only the prompt itself can turn it on', () => {
    panel.showAgentCard(card)
    fromPanel(IPC.panelAgent, 'always')
    panel.closePanel()
    panel.showAgentCard({ ...card, approve: { action: 'Click "Save"' } })
    handlers.get(IPC.panelAgent)!({ sender: {} }, 'always')
    expect(deps.onAlwaysAllow).not.toHaveBeenCalled()
    fromPanel(IPC.panelAgent, 'always')
    expect(deps.onAlwaysAllow).toHaveBeenCalledOnce()
    expect(deps.onAgent).not.toHaveBeenCalled()
  })

  it('shows the warning first: one click does not turn it on', () => {
    const ts = readFileSync('src/renderer/panel.ts', 'utf8')
    const html = readFileSync('src/renderer/panel.html', 'utf8')
    expect(ts).toMatch(
      /'agent-always'\)\.addEventListener\('click', \(\) => confirmAlways\(true\)\)/
    )
    expect(ts.match(/agent\('always'\)/g)).toHaveLength(1)
    expect(ts).toMatch(/'always-on'[\s\S]{0,80}agent\('always'\)/)
    const box = /<div id="agent-always-confirm"[\s\S]*?<\/div>/.exec(html)![0]
    expect(box).toContain('settings.alwaysAllowWarning')
  })
})
