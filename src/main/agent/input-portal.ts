/**
 * Linux Wayland input through the xdg-desktop-portal RemoteDesktop interface. The desktop shows
 * its own consent dialog ("Allow OpenRobin to gain remote control privileges?"), and the user
 * can revoke it. This is the supported path. Why not ydotool: docs/agent.md.
 * Tested on KDE Plasma 6.8 (nested KWin): docs/platform-notes.md.
 */
import dbus from 'dbus-next'
import { readFile, writeFile } from 'node:fs/promises'
import type { KeyCombo, MouseButton, ScrollDir } from '../../shared/agent-action'
import {
  charKeysym,
  comboKeysyms,
  EVDEV_BUTTON,
  toStreamPoint,
  type PortalStream
} from '../../shared/agent-keys'
import type { Point } from '../../shared/pointing'
import { getBus, portalRequest, registerAppId, type DBusIface } from '../dbus-types'
import { log } from '../log'
import type { InputBackend } from './input'

const V = (sig: string, v: unknown): dbus.Variant => new dbus.Variant(sig, v)
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** Device types of the portal: keyboard (1) and pointer (2). */
const DEVICES = 3
/** Remember the permission until the user revokes it (the user can still say no in the dialog). */
const PERSIST_UNTIL_REVOKED = 2
const KEY_GAP_MS = 8
const CLICK_GAP_MS = 60

export class PortalInput implements InputBackend {
  readonly name = 'xdg-desktop-portal RemoteDesktop'
  private rd: DBusIface | null = null
  private session = ''
  private streams: PortalStream[] = []
  private readonly heldKeys = new Set<number>()
  private readonly heldButtons = new Set<number>()

  /** `tokenFile` keeps the restore token, so the desktop need not ask again. */
  constructor(private readonly tokenFile: string) {}

  async start(): Promise<void> {
    await registerAppId()
    const bus = getBus()
    const obj = await bus.getProxyObject(
      'org.freedesktop.portal.Desktop',
      '/org/freedesktop/portal/desktop'
    )
    const rd = obj.getInterface('org.freedesktop.portal.RemoteDesktop') as unknown as DBusIface
    const sc = obj.getInterface('org.freedesktop.portal.ScreenCast') as unknown as DBusIface
    const tag = `or_rd_${Date.now()}`

    let resp = portalRequest(bus, `${tag}_c`)
    await rd.CreateSession({
      handle_token: V('s', `${tag}_c`),
      session_handle_token: V('s', `openrobin_rd_${Date.now()}`)
    })
    let r = await resp
    if (r.code !== 0) throw new Error('The desktop could not start a remote control session.')
    this.session = r.results['session_handle']?.value as string

    const token = await this.readToken()
    resp = portalRequest(bus, `${tag}_d`)
    await rd.SelectDevices(this.session, {
      handle_token: V('s', `${tag}_d`),
      types: V('u', DEVICES),
      persist_mode: V('u', PERSIST_UNTIL_REVOKED),
      ...(token ? { restore_token: V('s', token) } : {})
    })
    r = await resp
    if (r.code !== 0) throw new Error('The desktop does not allow keyboard and pointer control.')

    // The pointer needs a stream to move to a place: the portal gives positions inside a stream.
    resp = portalRequest(bus, `${tag}_s`)
    await sc.SelectSources(this.session, {
      handle_token: V('s', `${tag}_s`),
      types: V('u', 1),
      multiple: V('b', true),
      cursor_mode: V('u', 1)
    })
    r = await resp
    if (r.code !== 0) throw new Error('The desktop does not share the screen for pointer control.')

    // The desktop shows its consent dialog here. The call waits for the answer of the user.
    resp = portalRequest(bus, `${tag}_st`)
    await rd.Start(this.session, '', { handle_token: V('s', `${tag}_st`) })
    r = await resp
    if (r.code !== 0) {
      await this.close()
      throw new Error('You did not allow remote control. OpenRobin needs it to click and type.')
    }
    this.streams = readStreams(r.results['streams']?.value)
    if (this.streams.length === 0) {
      await this.close()
      throw new Error('The desktop gave no screen for pointer control.')
    }
    const saved = r.results['restore_token']?.value
    if (typeof saved === 'string') await this.saveToken(saved)
    this.rd = rd
    log('agent', 'portal input ready', `${this.streams.length} stream(s)`)
  }

  private call(method: string, ...args: unknown[]): Promise<unknown> {
    if (!this.rd) throw new Error('The input session is not open.')
    return this.rd[method]!(this.session, {}, ...args)
  }

  async moveTo(p: Point): Promise<void> {
    const t = toStreamPoint(p, this.streams)
    if (!t) throw new Error('No screen for the pointer.')
    await this.call('NotifyPointerMotionAbsolute', t.node, t.x, t.y)
  }

  private async button(code: number, down: boolean): Promise<void> {
    if (down) this.heldButtons.add(code)
    else this.heldButtons.delete(code)
    await this.call('NotifyPointerButton', code, down ? 1 : 0)
  }

  async click(button: MouseButton, count: 1 | 2): Promise<void> {
    const code = EVDEV_BUTTON[button]
    for (let i = 0; i < count; i++) {
      await this.button(code, true)
      await sleep(CLICK_GAP_MS)
      await this.button(code, false)
      if (i + 1 < count) await sleep(CLICK_GAP_MS)
    }
  }

  async scroll(dir: ScrollDir, amount: number): Promise<void> {
    const axis = dir === 'up' || dir === 'down' ? 0 : 1
    const steps = dir === 'down' || dir === 'right' ? amount : -amount
    await this.call('NotifyPointerAxisDiscrete', axis, steps)
  }

  private async key(sym: number, down: boolean): Promise<void> {
    if (down) this.heldKeys.add(sym)
    else this.heldKeys.delete(sym)
    await this.call('NotifyKeyboardKeysym', sym, down ? 1 : 0)
  }

  async typeText(text: string, signal: AbortSignal): Promise<void> {
    for (const ch of text) {
      if (signal.aborted) throw new Error('stopped')
      const sym = charKeysym(ch)
      await this.key(sym, true)
      await this.key(sym, false)
      await sleep(KEY_GAP_MS)
    }
  }

  async pressKey(combo: KeyCombo): Promise<void> {
    const { modifiers, key } = comboKeysyms(combo)
    for (const m of modifiers) await this.key(m, true)
    await this.key(key, true)
    await this.key(key, false)
    for (const m of [...modifiers].reverse()) await this.key(m, false)
  }

  async releaseAll(): Promise<void> {
    if (!this.rd) return
    for (const b of [...this.heldButtons]) await this.button(b, false).catch(() => undefined)
    for (const k of [...this.heldKeys]) await this.key(k, false).catch(() => undefined)
  }

  async close(): Promise<void> {
    const session = this.session
    this.rd = null
    this.session = ''
    if (!session) return
    try {
      const obj = await getBus().getProxyObject('org.freedesktop.portal.Desktop', session)
      await (obj.getInterface('org.freedesktop.portal.Session') as unknown as DBusIface).Close()
    } catch (e) {
      log('agent', 'portal session close failed:', (e as Error).message)
    }
  }

  private async readToken(): Promise<string | null> {
    try {
      const t = (JSON.parse(await readFile(this.tokenFile, 'utf8')) as { token?: unknown }).token
      return typeof t === 'string' && t ? t : null
    } catch {
      return null
    }
  }

  private saveToken(token: string): Promise<void> {
    return writeFile(this.tokenFile, JSON.stringify({ token }), { mode: 0o600 }).catch(
      () => undefined
    )
  }
}

/** Read the `streams` of the Start response: a list of (node id, properties). */
function readStreams(value: unknown): PortalStream[] {
  if (!Array.isArray(value)) return []
  const out: PortalStream[] = []
  for (const item of value as [number, Record<string, dbus.Variant>][]) {
    const [node, props] = item
    const pos = props['position']?.value as [number, number] | undefined
    const size = props['size']?.value as [number, number] | undefined
    if (typeof node !== 'number' || !pos || !size) continue
    out.push({ node, x: pos[0], y: pos[1], width: size[0], height: size[1] })
  }
  return out
}
