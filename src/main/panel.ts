/**
 * The question panel: a small window next to the robin with a text box (typed question) or
 * clickable follow-up pills. It is its own window, because the overlay is click-through and
 * cannot take the keyboard focus. KWin places it on Wayland (see cursor.ts).
 */
import { BrowserWindow, ipcMain, screen } from 'electron'
import { join } from 'node:path'
import {
  IPC,
  type AgentCard,
  type AgentCardAction,
  type PanelInit,
  type WalkAction,
  type WalkCard
} from '../shared/ipc'
import { displayAt, placePanel } from '../shared/pointing'
import { fixedCorner, getLastPointer, setPanelPlacement } from './cursor'
import { log } from './log'

const WIDTH = 400
// The Marker cards are taller, and a card keeps 36px for its shadow (issue 31).
const ASK_HEIGHT = 138
const PILL_HEIGHT = 44
const PILLS_PAD = 12
/** The row of × and "Don't show these" under the pills (issue 51). */
const PILLS_BAR = 40
const WALK_HEIGHT = 264
const AGENT_HEIGHT = 216
// The approval prompt without its question: the question lines come on top.
const APPROVE_HEIGHT = 438
// The result card without its text and its next requests.
const RESULT_HEIGHT = 186
/** The step card sits in the bottom-right corner, above a task bar. */
const WALK_MARGIN = { right: 24, bottom: 88 }
/** A panel that nobody uses goes away after this time. */
const LIFETIME_MS = 60_000

let win: BrowserWindow | null = null
let timer: NodeJS.Timeout | undefined
let onAsk: (text: string, typed: boolean) => void = () => undefined
let onWalk: (action: WalkAction) => void = () => undefined
let onDismiss: () => void = () => undefined
let onAgent: (action: AgentCardAction) => void = () => undefined
let onHideSuggestions: () => void = () => undefined
let onAlwaysAllow: () => void = () => undefined
let onFollowUp: () => void = () => undefined
let mode: PanelInit['mode'] | null = null
/** The agent card in the window is the approval prompt (next to the pointer). */
let agentApprove = false
/** The newest content of the card. A reload for a new language draws it again. */
let lastInit: PanelInit | null = null

export function initPanel(deps: {
  /** `typed` is false for a pill: its text comes from the model (ADR 0021). */
  onAsk: (text: string, typed: boolean) => void
  onWalk: (action: WalkAction) => void
  /** The user closed the box (Escape or a click outside) without asking. */
  onDismiss: () => void
  /** A button of the agent card: Stop, or the answer to the approval prompt. */
  onAgent: (action: AgentCardAction) => void
  /** "Don't show these" on the follow-up pills: save showSuggestions: false. */
  onHideSuggestions: () => void
  /** The user read the warning on the approval prompt and turned on Always allow (ADR 0030). */
  onAlwaysAllow: () => void
  /** "Ask a follow-up" on the result card. */
  onFollowUp: () => void
}): void {
  onAgent = deps.onAgent
  onHideSuggestions = deps.onHideSuggestions
  onAlwaysAllow = deps.onAlwaysAllow
  onFollowUp = deps.onFollowUp
  onAsk = deps.onAsk
  onWalk = deps.onWalk
  onDismiss = deps.onDismiss
  ipcMain.on(IPC.panelWalk, (e, action: unknown) => {
    if (!trusted(e) || mode !== 'walk') return
    if (action === 'next' || action === 'stop') onWalk(action)
  })
  const trusted = (e: Electron.IpcMainEvent): boolean => !!win && e.sender === win.webContents
  ipcMain.on(IPC.panelAgent, (e, action: unknown) => {
    if (!trusted(e) || mode !== 'agent') return
    if (action === 'stop' || action === 'once' || action === 'job' || action === 'deny') {
      onAgent(action)
    } else if (action === 'always' && agentApprove) onAlwaysAllow()
  })
  ipcMain.on(IPC.panelAsk, (e, text: unknown) => {
    if (!trusted(e) || typeof text !== 'string' || !text.trim()) return
    const typed = mode === 'ask'
    closePanel()
    onAsk(text.trim().slice(0, 500), typed)
  })
  ipcMain.on(IPC.panelClose, (e) => {
    if (!trusted(e) || mode === 'walk' || mode === 'agent') return
    closePanel()
    onDismiss()
  })
  ipcMain.on(IPC.panelHideSuggestions, (e) => {
    if (!trusted(e) || mode !== 'pills' || !lastInit?.followUp) return
    closePanel()
    onHideSuggestions()
  })
  ipcMain.on(IPC.panelFollowUp, (e) => {
    if (!trusted(e) || mode !== 'result') return
    closePanel()
    onFollowUp()
  })
}

export function closePanel(): void {
  clearTimeout(timer)
  mode = null
  setPanelPlacement(null)
  if (win && !win.isDestroyed()) win.destroy()
  win = null
}

/**
 * The language changed: load the page again, then send the card again. A job that waits for
 * an approval keeps its Allow and Deny buttons.
 */
export function reloadPanelForLanguage(): void {
  const w = win
  const init = lastInit
  if (!w || w.isDestroyed() || !init) return
  w.webContents.once('did-finish-load', () => w.webContents.send(IPC.panelInit, init))
  w.webContents.reload()
}

/** The panel window, for the screenshot dev tool. */
export const getPanelWindow = (): BrowserWindow | null => (win && !win.isDestroyed() ? win : null)

function open(init: PanelInit, height: number): void {
  closePanel()
  const ask = init.mode === 'ask'
  mode = init.mode
  lastInit = init
  const pointer = getLastPointer() ?? fixedCorner()
  const displays = screen.getAllDisplays().map((d) => ({ bounds: d.bounds }))
  const bounds = (displayAt(displays, pointer) ?? displays[0])?.bounds
  if (!bounds) return
  // A long question must not push the buttons off a short screen: the question scrolls (issue 31).
  height = Math.min(height, bounds.height - 16)
  // The approval prompt sits next to the pointer. The other cards sit in the corner.
  const corner =
    init.mode === 'walk' ||
    init.mode === 'result' ||
    (init.mode === 'agent' && !init.agent?.approve)
  const at = corner
    ? {
        x: bounds.x + bounds.width - WIDTH - WALK_MARGIN.right,
        y: bounds.y + bounds.height - height - WALK_MARGIN.bottom
      }
    : placePanel(pointer, { width: WIDTH, height }, bounds)
  const caption = `openrobin panel ${init.mode}`
  const w = new BrowserWindow({
    x: at.x,
    y: at.y,
    width: WIDTH,
    height,
    title: caption,
    frame: false,
    transparent: true,
    hasShadow: false,
    resizable: false,
    movable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    // Only the text box needs the keyboard. The pills must not steal the focus.
    focusable: ask,
    show: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  })
  win = w
  w.on('page-title-updated', (e) => e.preventDefault())
  w.setAlwaysOnTop(true, 'screen-saver')
  w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  w.webContents.on('will-navigate', (e) => e.preventDefault())
  w.webContents.once('did-finish-load', () => w.webContents.send(IPC.panelInit, init))
  w.once('ready-to-show', () => {
    if (ask) {
      w.show()
      w.focus()
    } else w.showInactive()
  })
  w.on('closed', () => {
    if (win === w) win = null
  })
  if (process.env['ELECTRON_RENDERER_URL']) {
    void w.loadURL(`${process.env['ELECTRON_RENDERER_URL']}/panel.html`)
  } else {
    void w.loadFile(join(import.meta.dirname, '../renderer/panel.html'))
  }
  // Wayland ignores the position above, so KWin moves the window (and focuses the text box).
  setPanelPlacement({
    caption,
    x: at.x,
    y: at.y,
    width: WIDTH,
    height,
    activate: ask
  })
  // The walkthrough card stays until the walkthrough ends, and a result until the user closes it.
  if (init.mode === 'ask' || init.mode === 'pills') timer = setTimeout(closePanel, LIFETIME_MS)
  log('panel', 'open', init.mode, at)
}

/** Show the text box for a typed question. */
export function openAskBox(): void {
  open({ mode: 'ask', suggestions: [] }, ASK_HEIGHT)
}

/** Show follow-up questions as pills. A click on a pill asks it. The morning ideas pass
 * `followUp` false: morningEnabled turns them off, so they get no "Don't show these" (ADR 0013). */
export function showPills(suggestions: string[], followUp = true): void {
  if (suggestions.length === 0) return
  open(
    { mode: 'pills', suggestions, followUp },
    PILLS_PAD + suggestions.length * PILL_HEIGHT + PILLS_BAR
  )
}

/** Show or update the card of a walkthrough (bottom-right corner, never takes the focus). */
export function showWalkCard(walk: WalkCard): void {
  open({ mode: 'walk', suggestions: [], walk }, WALK_HEIGHT)
}

/** Show the answer of a finished job. It stays until × or the next question (ADR 0029). */
export function showResultCard(result: string, suggestions: string[]): void {
  // About 38 characters fit on a line of the 17px text.
  const lines = Math.min(12, Math.ceil(result.length / 38) + 1)
  open(
    { mode: 'result', suggestions, result },
    RESULT_HEIGHT + lines * 24 + suggestions.length * PILL_HEIGHT
  )
}

/** A new spoken request starts: the old answer goes. The other cards stay. */
export function closeResultCard(): void {
  if (mode === 'result') closePanel()
}

/** True while the walkthrough card is on the screen. */
export const walkCardShown = (): boolean => mode === 'walk'

/**
 * Show or update the card of an agent job. With `approve` it is the approval prompt, next to the
 * pointer. It never takes the focus, so the typed text of the agent goes to the right window.
 */
export function showAgentCard(agent: AgentCard): void {
  // The same kind of card: send the new text. A new window each time would flicker.
  if (win && !win.isDestroyed() && mode === 'agent' && agentApprove === !!agent.approve) {
    lastInit = { mode: 'agent', suggestions: [], agent }
    win.webContents.send(IPC.panelInit, lastInit)
    return
  }
  agentApprove = !!agent.approve
  // Long text to type needs more lines: the user must be able to read all of it.
  // About 34 characters fit on a line of the 18px question, after a lead-in of about 32.
  const extra = agent.approve
    ? Math.min(20, Math.ceil((agent.approve.action.length + 32) / 34)) * 26
    : 0
  open(
    { mode: 'agent', suggestions: [], agent },
    agent.approve ? APPROVE_HEIGHT + extra : AGENT_HEIGHT
  )
}

/** True while the agent card or the approval prompt is on the screen. */
export const agentCardShown = (): boolean => mode === 'agent'

/** True while the panel holds something that the user works with: a question box or a card. */
/** True while follow-up pills show. A routine must not replace them. */
export const pillsShown = (): boolean => mode === 'pills'

export const panelInUse = (): boolean => mode === 'ask' || mode === 'walk' || mode === 'agent'
