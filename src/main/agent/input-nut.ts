/**
 * Input for macOS and X11, through `@nut-tree-fork/libnut` (an optional native module). macOS
 * needs the Accessibility permission. Wayland has no global input injection for plain apps, so
 * Wayland uses the portal backend instead (input-portal.ts).
 */
import type { KeyCombo, MouseButton, ScrollDir } from '../../shared/agent-action'
import type { Point } from '../../shared/pointing'
import { log } from '../log'
import type { InputBackend } from './input'

/** The part of libnut that the backend uses. */
interface Libnut {
  moveMouse(x: number, y: number): void
  mouseClick(button?: string, double?: boolean): void
  mouseToggle(down?: string, button?: string): void
  scrollMouse(x: number, y: number): void
  keyTap(key: string, modifier?: string | string[]): void
  keyToggle(key: string, down: string, modifier?: string | string[]): void
  typeString(text: string): void
}

export interface NutOptions {
  /** Throws with a message for the user when the system does not allow input (macOS Accessibility). */
  ensurePermission(): Promise<void>
  /** Global logical position to the native position of the system (X11 uses scaled pixels). */
  toNative(p: Point): Point
  /** macOS names the Command key "command". */
  meta: 'command' | 'super'
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
const KEY_GAP_MS = 8
const NAMED: Record<string, string> = {
  Enter: 'enter',
  Tab: 'tab',
  Backspace: 'backspace',
  Delete: 'delete',
  Escape: 'escape',
  Up: 'up',
  Down: 'down',
  Left: 'left',
  Right: 'right',
  Home: 'home',
  End: 'end',
  PageUp: 'pageup',
  PageDown: 'pagedown',
  Space: 'space',
  // Media keys of direct commands (ADR 0021). libnut has them on macOS and on X11.
  PlayPause: 'audio_play',
  NextTrack: 'audio_next',
  PreviousTrack: 'audio_prev',
  VolumeUp: 'audio_vol_up',
  VolumeDown: 'audio_vol_down',
  Mute: 'audio_mute'
}

export class NutInput implements InputBackend {
  readonly name = 'libnut'
  private lib: Libnut | null = null

  constructor(private readonly opts: NutOptions) {}

  async start(): Promise<void> {
    await this.opts.ensurePermission()
    try {
      // The platform package has the native binary. The wrapper package needs more modules.
      const mod =
        process.platform === 'darwin'
          ? await import('@nut-tree-fork/libnut-darwin')
          : await import('@nut-tree-fork/libnut-linux')
      this.lib = ((mod as { default?: unknown }).default ?? mod) as Libnut
    } catch (e) {
      log('agent', 'libnut failed to load:', (e as Error).message)
    }
    if (!this.lib) throw new Error('The input module of OpenRobin is not available on this system.')
  }

  private get nut(): Libnut {
    if (!this.lib) throw new Error('The input module is not started.')
    return this.lib
  }

  async moveTo(p: Point): Promise<void> {
    const n = this.opts.toNative(p)
    this.nut.moveMouse(n.x, n.y)
  }

  async click(button: MouseButton, count: 1 | 2): Promise<void> {
    this.nut.mouseClick(button, count === 2)
  }

  async scroll(dir: ScrollDir, amount: number): Promise<void> {
    // libnut scrolls by (x, y) steps. A positive y scrolls up.
    const map: Record<ScrollDir, [number, number]> = {
      up: [0, amount],
      down: [0, -amount],
      left: [-amount, 0],
      right: [amount, 0]
    }
    const [x, y] = map[dir]
    this.nut.scrollMouse(x, y)
  }

  async typeText(text: string, signal: AbortSignal): Promise<void> {
    for (const ch of text) {
      if (signal.aborted) throw new Error('stopped')
      this.nut.typeString(ch)
      await sleep(KEY_GAP_MS)
    }
  }

  async pressKey(combo: KeyCombo): Promise<void> {
    const key = NAMED[combo.key] ?? combo.key
    const mods = combo.modifiers.map((m) =>
      m === 'meta' ? this.opts.meta : m === 'ctrl' ? 'control' : m
    )
    this.nut.keyTap(key, mods)
  }

  /** Every call of libnut is one whole press and release, so only a button can stay down. */
  async releaseAll(): Promise<void> {
    for (const b of ['left', 'right', 'middle']) {
      try {
        this.lib?.mouseToggle('up', b)
      } catch {
        // Nothing more can be done for a button that cannot be released.
      }
    }
  }

  async close(): Promise<void> {
    this.lib = null
  }
}
