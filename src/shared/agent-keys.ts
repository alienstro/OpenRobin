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
  Space: 0x20,
  // XF86 keysyms of the media keys of direct commands (ADR 0021).
  PlayPause: 0x1008ff14,
  NextTrack: 0x1008ff17,
  PreviousTrack: 0x1008ff16,
  VolumeUp: 0x1008ff13,
  VolumeDown: 0x1008ff11,
  Mute: 0x1008ff12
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
 * outside every stream gives null: the user approved that spot, so the pointer must not go to
 * another spot on a screen that the user did not share (review S2).
 */
export function toStreamPoint(
  p: Point,
  streams: PortalStream[]
): { node: number; x: number; y: number } | null {
  const hit = streams.find(
    (s) => p.x >= s.x && p.x < s.x + s.width && p.y >= s.y && p.y < s.y + s.height
  )
  if (!hit) return null
  return { node: hit.node, x: p.x - hit.x, y: p.y - hit.y }
}
