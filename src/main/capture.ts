import { desktopCapturer, nativeImage, screen } from 'electron'
import { execFile } from 'node:child_process'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { log } from './log'
import { fitSize, primaryCropRect, type Size } from '../shared/pointing'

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

/** Longest side of the image we send to the model (Claude downsizes anything bigger anyway). */
const MAX_EDGE = 1568

export interface ModelShot {
  /** data: URL of the JPEG sent to the model */
  dataUrl: string
  /** pixel size of that JPEG: the coordinate space the model answers in */
  sent: Size
  method: Capture['method']
  /** real size of the capture before cropping/scaling */
  captured: Size
  ms: number
}

/**
 * Capture the primary display and prepare it for the model: crop to the primary display if the
 * capture spans several monitors, downscale to a known size, encode as JPEG. The temp file is
 * deleted unless OPENROBIN_KEEP_CAPTURES=1 (screenshots are private).
 */
export async function captureForModel(dir: string): Promise<ModelShot> {
  const t0 = Date.now()
  const cap = await captureScreen(dir)
  try {
    let img = nativeImage.createFromPath(cap.path)
    if (img.isEmpty()) throw new Error('capture produced an empty image')
    const captured = img.getSize()
    const crop = primaryCropRect(
      captured,
      screen.getPrimaryDisplay().bounds,
      screen.getAllDisplays().map((d) => d.bounds)
    )
    if (crop) img = img.crop({ x: crop.x, y: crop.y, width: crop.width, height: crop.height })
    const full = img.getSize()
    const sent = fitSize(full.width, full.height, MAX_EDGE)
    if (sent.width !== full.width) img = img.resize({ ...sent, quality: 'best' })
    const jpeg = img.toJPEG(80)
    return {
      dataUrl: `data:image/jpeg;base64,${jpeg.toString('base64')}`,
      sent,
      method: cap.method,
      captured,
      ms: Date.now() - t0
    }
  } finally {
    if (process.env['OPENROBIN_KEEP_CAPTURES'] !== '1') await rm(cap.path, { force: true })
  }
}
