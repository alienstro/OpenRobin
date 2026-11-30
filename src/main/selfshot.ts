import { writeFile, mkdir } from 'node:fs/promises'
import { dirname } from 'node:path'
import { app } from 'electron'
import {
  getOverlay,
  overlayBounds,
  sendBubble,
  sendBuddyMove,
  sendBuddyState,
  sendConfig,
  sendPoint,
  sendStatus
} from './overlay'
import { openSettings } from './settings-window'
import { log } from './log'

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
  sendConfig({ followCursor: true, showCaptions: true, hotkeyLabel: 'Ctrl+Alt+Space', hud: false })
  const at = { x: b.width * 0.35, y: b.height * 0.4 }
  sendBuddyMove({ ...at, source: 'kwin' })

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
  sendPoint({ x: b.width * 0.78, y: b.height * 0.3, label: 'Save button', holdMs: 30_000 })
  await shot('pointing', 1500)
  sendPoint(null)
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
