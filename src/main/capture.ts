import { desktopCapturer, nativeImage, screen, type Display, type NativeImage } from 'electron'
import { execFile } from 'node:child_process'
import { mkdir, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { log } from './log'
import { promptScreenAccess, screenStatus } from './mac-permissions'
import type { ScreenShot } from '../shared/annotations'
import { bgraToGray, type Gray } from '../shared/locate'
import { displayCropRect, fitSize, orderDisplays, type Point, type Size } from '../shared/pointing'

const run = promisify(execFile)

/** The model gets at most this many screens. Each image costs tokens. */
const MAX_SCREENS = 4
/** Longest side of one image that we send to the model. */
const MAX_EDGE = 1568

type CaptureMode = 'agent' | 'tracking'
type Method = 'spectacle' | 'desktopCapturer'

/** Native size of a display in physical px. */
function physicalSize(d: Display): Size {
  return {
    width: Math.round(d.size.width * d.scaleFactor),
    height: Math.round(d.size.height * d.scaleFactor)
  }
}

/** KDE: the Spectacle CLI uses the KWin ScreenShot2 interface, so it never shows a prompt. */
async function viaSpectacle(file: string): Promise<void> {
  await run('spectacle', ['--background', '--nonotify', '--fullscreen', '--output', file], {
    timeout: 10000
  })
}

/**
 * Electron desktopCapturer. On Wayland this uses the ScreenCast portal. The portal shows a
 * picker each session, and the user can pick only some screens.
 */
async function viaDesktopCapturer(
  displays: Display[],
  mode: CaptureMode
): Promise<Map<number, NativeImage>> {
  const big = displays
    .map((display) => {
      const size = physicalSize(display)
      return mode === 'agent' ? fitSize(size.width, size.height, MAX_EDGE) : size
    })
    .reduce(
      (m, s) => ({ width: Math.max(m.width, s.width), height: Math.max(m.height, s.height) }),
      { width: 1, height: 1 }
    )
  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: big })
  const out = new Map<number, NativeImage>()
  displays.forEach((d, i) => {
    const src =
      sources.find((s) => s.display_id === String(d.id)) ??
      (sources.length === displays.length ? sources[i] : undefined)
    if (src && !src.thumbnail.isEmpty()) out.set(d.id, src.thumbnail)
  })
  if (out.size === 0) throw new Error('desktopCapturer returned no frame')
  return out
}

const SCREEN_OFF =
  'OpenRobin has no Screen Recording permission. Open System Settings › Privacy & Security › Screen Recording, turn on OpenRobin, then start OpenRobin again.'

/**
 * macOS: without the permission, desktopCapturer still returns images, but only of the
 * wallpaper. So we refuse a capture that macOS has denied or has not allowed after the call.
 * A 'not-determined' state may go on: the first capture makes macOS show its own prompt.
 * Only a question from the user (`prompt`) opens the dialog. The screen watcher stays quiet.
 */
function assertScreenAccess(before: boolean, prompt: boolean): void {
  if (process.platform !== 'darwin') return
  const s = screenStatus()
  if (s === 'granted' || (before && s === 'not-determined')) return
  if (prompt) void promptScreenAccess()
  throw new Error(SCREEN_OFF)
}

async function grab(
  dir: string,
  displays: Display[],
  prompt: boolean,
  mode: CaptureMode = 'tracking'
): Promise<{ images: Map<number, NativeImage>; method: Method }> {
  assertScreenAccess(true, prompt)
  const kde =
    process.env['OPENROBIN_CAPTURE'] !== 'electron' &&
    (process.env['XDG_CURRENT_DESKTOP'] ?? '').includes('KDE')
  if (kde) {
    await mkdir(dir, { recursive: true })
    const file = join(dir, `screen-${Date.now()}.png`)
    try {
      await viaSpectacle(file)
      const whole = nativeImage.createFromBuffer(await readFile(file))
      if (whole.isEmpty()) throw new Error('capture produced an empty image')
      const all = screen.getAllDisplays().map((d) => d.bounds)
      const images = new Map<number, NativeImage>()
      for (const d of displays) {
        const crop = displayCropRect(whole.getSize(), d.bounds, all)
        images.set(d.id, crop ? whole.crop(crop) : whole)
      }
      return { images, method: 'spectacle' }
    } catch (e) {
      log('capture', 'spectacle failed, falling back:', (e as Error).message)
    } finally {
      // Screenshots are private: delete the file unless the developer keeps it.
      if (process.env['OPENROBIN_KEEP_CAPTURES'] !== '1') await rm(file, { force: true })
    }
  }
  const images = await viaDesktopCapturer(displays, mode)
  assertScreenAccess(false, prompt)
  return { images, method: 'desktopCapturer' }
}

export interface ModelShots {
  screens: ScreenShot[]
  /** A small gray copy of each screen, for pins and walkthrough steps. Key: display id. */
  frames: Map<number, Gray>
  method: Method
  ms: number
}

/**
 * A gray copy of the capture at its native size (no resize: a scroll of whole pixels gives an
 * exact copy, so the match is exact). One frame is up to 4 MB.
 */
function grayFrame(img: NativeImage): Gray {
  const size = img.getSize()
  return bgraToGray(img.toBitmap(), size.width, size.height)
}

/**
 * True when we can take a screenshot again and again with no prompt. Spectacle on KDE and
 * X11 or macOS can. The ScreenCast portal (other Wayland desktops) shows a picker, so the
 * watcher stays off there.
 */
export function canWatchScreen(): boolean {
  const kde =
    process.env['OPENROBIN_CAPTURE'] !== 'electron' &&
    (process.env['XDG_CURRENT_DESKTOP'] ?? '').includes('KDE')
  return kde || process.env['XDG_SESSION_TYPE'] !== 'wayland'
}

/** Only the small gray frames, no JPEG. The watcher calls this every second or so. */
export async function captureFrames(
  dir: string,
  pointer: Point | null
): Promise<Map<number, Gray>> {
  const displays = orderDisplays(
    screen.getAllDisplays(),
    pointer,
    screen.getPrimaryDisplay()
  ).slice(0, MAX_SCREENS)
  const { images } = await grab(dir, displays, false)
  const frames = new Map<number, Gray>()
  for (const d of displays) {
    const img = images.get(d.id)
    if (!img) continue
    frames.set(d.id, grayFrame(img))
  }
  return frames
}

/**
 * Capture every screen (up to MAX_SCREENS) and prepare each one for the model: scale it down
 * and encode it as JPEG. The screen with the pointer is screen 1.
 */
export async function captureForModel(
  dir: string,
  pointer: Point | null,
  mode: CaptureMode = 'tracking'
): Promise<ModelShots> {
  const t0 = Date.now()
  const all = screen.getAllDisplays()
  const displays = orderDisplays(all, pointer, screen.getPrimaryDisplay()).slice(0, MAX_SCREENS)
  const { images, method } = await grab(dir, displays, true, mode)
  const screens: ScreenShot[] = []
  const frames = new Map<number, Gray>()
  for (const d of displays) {
    let img = images.get(d.id)
    if (!img) continue
    const full = img.getSize()
    if (mode === 'tracking') frames.set(d.id, grayFrame(img))
    const sent = fitSize(full.width, full.height, MAX_EDGE)
    if (sent.width !== full.width) img = img.resize({ ...sent, quality: 'better' })
    screens.push({
      index: screens.length + 1,
      displayId: d.id,
      dataUrl: `data:image/jpeg;base64,${img.toJPEG(80).toString('base64')}`,
      sent,
      display: { width: d.bounds.width, height: d.bounds.height }
    })
  }
  if (screens.length === 0) throw new Error('capture produced no image')
  return { screens, frames, method, ms: Date.now() - t0 }
}
