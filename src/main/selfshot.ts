import { writeFile, mkdir } from 'node:fs/promises'
import { dirname } from 'node:path'
import { app } from 'electron'
import { getOverlay, overlayBounds, sendBuddyMove, sendPtt, sendStatus } from './overlay'
import { log } from './log'

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/**
 * Dev tool: `OPENROBIN_SELFSHOT=docs/shots/overlay npm run dev` renders the overlay alone
 * (via capturePage, so nothing from your real desktop leaks in) and exits.
 */
export async function runSelfShot(prefix: string): Promise<void> {
  const win = getOverlay()
  if (!win) return
  const b = overlayBounds()
  await mkdir(dirname(prefix), { recursive: true })
  sendStatus({ session: 'demo', cursor: 'kwin script', hotkey: 'portal GlobalShortcuts bound' })
  const shots: Array<[string, boolean, number, number]> = [
    ['idle', false, b.width * 0.35, b.height * 0.4],
    ['listening', true, b.width * 0.6, b.height * 0.65]
  ]
  for (const [name, down, x, y] of shots) {
    sendBuddyMove({ x, y, source: 'kwin' })
    sendPtt({ down, source: 'portal' })
    await sleep(500)
    const img = await win.webContents.capturePage()
    await writeFile(`${prefix}-${name}.png`, img.toPNG())
    log('selfshot', 'wrote', `${prefix}-${name}.png`)
  }
  app.quit()
}
