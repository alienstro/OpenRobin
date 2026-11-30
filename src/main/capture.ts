import { desktopCapturer, screen } from 'electron'
import { execFile } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { log } from './log'

const run = promisify(execFile)

export interface Capture {
  path: string
  method: 'spectacle' | 'desktopCapturer'
  width: number
  height: number
}

/** Native screen size in physical px (what the screenshot should be). */
function physicalSize(): { width: number; height: number } {
  const d = screen.getPrimaryDisplay()
  return {
    width: Math.round(d.size.width * d.scaleFactor),
    height: Math.round(d.size.height * d.scaleFactor)
  }
}

/** KDE: Spectacle's CLI uses KWin's privileged ScreenShot2 interface, so no prompt, ever. */
async function viaSpectacle(file: string): Promise<void> {
  await run('spectacle', ['--background', '--nonotify', '--fullscreen', '--output', file], {
    timeout: 10000
  })
}

/**
 * Electron desktopCapturer. On Wayland this goes through the ScreenCast portal and shows a
 * picker/permission prompt each session (Chromium does not persist restore tokens).
 */
async function viaDesktopCapturer(file: string): Promise<void> {
  const { width, height } = physicalSize()
  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: { width, height }
  })
  const src = sources[0]
  if (!src || src.thumbnail.isEmpty()) throw new Error('desktopCapturer returned no frame')
  await writeFile(file, src.thumbnail.toPNG())
}

export async function captureScreen(dir: string): Promise<Capture> {
  await mkdir(dir, { recursive: true })
  const file = join(dir, `screen-${Date.now()}.png`)
  const kde =
    process.env['OPENROBIN_CAPTURE'] !== 'electron' &&
    (process.env['XDG_CURRENT_DESKTOP'] ?? '').includes('KDE')
  if (kde) {
    try {
      await viaSpectacle(file)
      return { path: file, method: 'spectacle', ...physicalSize() }
    } catch (e) {
      log('capture', 'spectacle failed, falling back:', (e as Error).message)
    }
  }
  await viaDesktopCapturer(file)
  return { path: file, method: 'desktopCapturer', ...physicalSize() }
}
