/**
 * Key and pointer numbers for the Linux RemoteDesktop portal: X11 keysyms, evdev buttons, and
 * the map from a global position to the position inside a stream. Pure, so the tests can run it.
 */
import type { KeyCombo, MouseButton, Modifier } from './agent-action'
import type { Point } from './pointing'

/** Linux evdev codes for the pointer buttons (BTN_LEFT, BTN_RIGHT, BTN_MIDDLE). */
export const EVDEV_BUTTON: Record<MouseButton, number> = { left: 272, right: 273, middle: 274 }

const NAMED_KEYSYM: Record<string, number> = {
  Enter: 0xff0d,
  Tab: 0xff09,
  Backspace: 0xff08,
  Delete: 0xffff,
  Escape: 0xff1b,
  Up: 0xff52,
  Down: 0xff54,
  Left: 0xff51,
  Right: 0xff53,
  Home: 0xff50,
  End: 0xff57,
  PageUp: 0xff55,
  PageDown: 0xff56,
  Space: 0x20
}

const MODIFIER_KEYSYM: Record<Modifier, number> = {
  ctrl: 0xffe3,
  alt: 0xffe9,
  shift: 0xffe1,
  meta: 0xffeb
}

/** The keysym of one typed character. Latin-1 keeps its code. Other characters use 0x01000000 + code. */
export function charKeysym(ch: string): number {
  const cp = ch.codePointAt(0) ?? 0x20
  if (ch === '\n' || ch === '\r') return NAMED_KEYSYM['Enter'] as number
  if (ch === '\t') return NAMED_KEYSYM['Tab'] as number
  return (cp >= 0x20 && cp <= 0x7e) || (cp >= 0xa0 && cp <= 0xff) ? cp : 0x01000000 + cp
}

/** The keysyms of a combo: the modifiers first, then the key. */
export function comboKeysyms(c: KeyCombo): { modifiers: number[]; key: number } {
  const key = NAMED_KEYSYM[c.key] ?? charKeysym(c.key)
  return { modifiers: c.modifiers.map((m) => MODIFIER_KEYSYM[m]), key }
}

/** A stream of the portal: one monitor. Position and size are in global logical pixels. */
export interface PortalStream {
  node: number
  x: number
  y: number
  width: number
  height: number
}

/**
 * The stream that holds a global position, and the position inside that stream. A position
 * outside every stream goes to the nearest edge of the first stream: the pointer never leaves the
 * desktop.
 */
export function toStreamPoint(
  p: Point,
  streams: PortalStream[]
): { node: number; x: number; y: number } | null {
  const hit =
    streams.find((s) => p.x >= s.x && p.x < s.x + s.width && p.y >= s.y && p.y < s.y + s.height) ??
    streams[0]
  if (!hit) return null
  const clamp = (v: number, max: number): number => Math.min(Math.max(v, 0), Math.max(0, max - 1))
  return { node: hit.node, x: clamp(p.x - hit.x, hit.width), y: clamp(p.y - hit.y, hit.height) }
}
