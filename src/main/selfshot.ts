import { writeFile, mkdir } from 'node:fs/promises'
import { dirname } from 'node:path'
import { app, screen } from 'electron'
import {
  getOverlay,
  overlayBounds,
  sendBubble,
  sendBuddyMove,
  sendBuddyState,
  sendAnnotations,
  sendConfig,
  sendPoint,
  sendStatus
} from './overlay'
import { closePanel, getPanelWindow, openAskBox, showPills } from './panel'
import { openSettings } from './settings-window'
import { log } from './log'
import { DOODLES } from '../shared/doodles'

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/**
 * Dev tool: `OPENROBIN_SELFSHOT=docs/shots/overlay npm run dev` renders the overlay in each state
 * plus the settings window (via capturePage, so nothing from your real desktop leaks in) and exits.
 */
export async function runSelfShot(prefix: string): Promise<void> {
  const win = getOverlay()
  if (!win) return
  const b = overlayBounds()
  await mkdir(dirname(prefix), { recursive: true })
  sendStatus({ session: 'demo' })
  sendConfig({
    followCursor: true,
    showCaptions: true,
    showShortcutHint: true,
    hotkeyLabel: 'Ctrl+Alt+Space',
    hotkeyToggle: false,
    hud: false
  })
  const displayId = screen.getPrimaryDisplay().id
  const at = { x: b.width * 0.35, y: b.height * 0.4 }
  sendBuddyMove({ displayId, ...at, source: 'kwin' })

  const panelShot = async (name: string): Promise<void> => {
    await sleep(900)
    const w = getPanelWindow()
    if (!w) return
    await writeFile(`${prefix}-${name}.png`, (await w.webContents.capturePage()).toPNG())
    log('selfshot', 'wrote', `${prefix}-${name}.png`)
  }

  const shot = async (name: string, wait = 500): Promise<void> => {
    await sleep(wait)
    await win.webContents.capturePage() // first frame can be one state behind
    await sleep(300)
    await writeFile(`${prefix}-${name}.png`, (await win.webContents.capturePage()).toPNG())
    log('selfshot', 'wrote', `${prefix}-${name}.png`)
  }

  sendBuddyState('idle')
  await shot('idle')
  sendBuddyState('listening')
  await shot('listening')
  sendBuddyState('thinking')
  await shot('thinking')
  sendBuddyState('speaking')
  sendBubble({
    text: 'Click the orange Save button in the top right corner.',
    kind: 'answer',
    sticky: true
  })
  await shot('speaking')
  sendBubble(null)
  const hold = 30_000
  const px = b.width * 0.78
  const py = b.height * 0.3
  sendPoint({ displayId, x: px, y: py, holdMs: hold })
  sendAnnotations([
    { id: 1, displayId, shape: { kind: 'ring', x: px, y: py }, label: 'Save button', holdMs: hold }
  ])
  await shot('pointing', 1500)
  sendAnnotations([
    {
      id: 2,
      displayId,
      shape: { kind: 'box', x: b.width * 0.1, y: b.height * 0.55, w: 420, h: 150 },
      label: 'Name field',
      holdMs: hold
    },
    {
      id: 3,
      displayId,
      shape: {
        kind: 'arrow',
        x1: b.width * 0.5,
        y1: b.height * 0.75,
        x2: b.width * 0.3,
        y2: b.height * 0.65
      },
      label: 'Then here',
      holdMs: hold
    },
    {
      id: 4,
      displayId,
      shape: {
        kind: 'line',
        x1: b.width * 0.55,
        y1: b.height * 0.2,
        x2: b.width * 0.7,
        y2: b.height * 0.2
      },
      label: 'This word',
      holdMs: hold
    },
    {
      id: 5,
      displayId,
      shape: {
        kind: 'doodle',
        x: b.width * 0.62,
        y: b.height * 0.55,
        w: 160,
        h: 160,
        strokes: DOODLES.apple
      },
      label: 'An apple',
      holdMs: hold
    },
    {
      // A blocky sketch beside the round apple: its corners must stay square (#57).
      id: 6,
      displayId,
      shape: {
        kind: 'doodle',
        x: b.width * 0.78,
        y: b.height * 0.5,
        w: 140,
        h: 220,
        strokes: [
          [
            [35, 0],
            [65, 0],
            [65, 25],
            [35, 25],
            [35, 0]
          ],
          [
            [35, 25],
            [65, 25],
            [65, 65],
            [35, 65],
            [35, 25]
          ],
          [
            [20, 25],
            [35, 25],
            [35, 55],
            [20, 55],
            [20, 25]
          ],
          [
            [65, 25],
            [80, 25],
            [80, 55],
            [65, 55],
            [65, 25]
          ],
          [
            [35, 65],
            [50, 65],
            [50, 100],
            [35, 100],
            [35, 65]
          ],
          [
            [50, 65],
            [65, 65],
            [65, 100],
            [50, 100],
            [50, 65]
          ],
          [
            [42, 10],
            [45, 10]
          ],
          [
            [55, 10],
            [58, 10]
          ]
        ]
      },
      label: 'A blocky figure',
      holdMs: hold
    },
    {
      id: 7,
      displayId,
      shape: {
        kind: 'doodle',
        x: b.width * 0.42,
        y: b.height * 0.3,
        w: 120,
        h: 120,
        strokes: DOODLES.star
      },
      label: 'A star',
      holdMs: hold
    }
  ])
  await shot('annotations', 1000)
  sendPoint(null)
  sendAnnotations(null)
  showPills(['How do I change the file type?', 'Where does it save?', 'Can I undo that?'])
  await panelShot('pills')
  openAskBox()
  await panelShot('ask')
  closePanel()
  sendBuddyState('idle')
  sendBubble({
    text: 'Your OpenRouter account is out of credits. Add some at openrouter.ai/credits.',
    kind: 'error',
    sticky: true
  })
  await shot('error')

  const settings = openSettings()
  await sleep(2500)
  await writeFile(`${prefix}-settings.png`, (await settings.webContents.capturePage()).toPNG())
  log('selfshot', 'wrote', `${prefix}-settings.png`)
  const js = (code: string): Promise<unknown> => settings.webContents.executeJavaScript(code)
  await js(
    `(() => { const i = document.getElementById('chat'); i.focus(); i.dispatchEvent(new Event('focus')) })()`
  )
  await sleep(500)
  await writeFile(
    `${prefix}-settings-combo.png`,
    (await settings.webContents.capturePage()).toPNG()
  )
  await js(
    `(() => { const i = document.getElementById('chat'); i.value = 'gemini'; i.dispatchEvent(new Event('input')) })()`
  )
  await sleep(500)
  await writeFile(
    `${prefix}-settings-search.png`,
    (await settings.webContents.capturePage()).toPNG()
  )
  app.quit()
}
