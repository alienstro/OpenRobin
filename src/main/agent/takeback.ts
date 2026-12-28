/**
 * Take back control: Esc, or a real move of the mouse while an action runs (ADR 0018), stops the job.
 * - Mouse: the pointer feed (KWin script on Wayland, Electron on X11 and macOS), with a
 *   PointerWatch that knows where the agent put the pointer.
 * - Esc on X11 and macOS: the shared key hook (`uiohook-napi`).
 * - Esc on Wayland: apps get no global keys, so the job asks the GlobalShortcuts portal for Esc
 *   while it runs. The session ends with the job, so Esc works as usual after it.
 * The Stop button and the tray item are always there. See docs/agent.md.
 */
import dbus from 'dbus-next'
import { PointerWatch } from '../../shared/agent-watch'
import type { Point } from '../../shared/pointing'
import { getBus, portalRequest, registerAppId, type DBusIface } from '../dbus-types'
import { getLastPointer, getPointerSource } from '../cursor'
import { hasAccessibility } from '../mac-permissions'
import { subscribeKeys } from '../key-hook'
import { log } from '../log'

/** uiohook scan code of the Escape key. */
const KEY_ESCAPE = 1
const POLL_MS = 30
/** The Escape shortcut may open a dialog on the first use. Do not wait for it for ever. */
const BIND_TIMEOUT_MS = 20_000

export interface TakeBack {
  readonly watch: PointerWatch
  /** The ways to stop that work now, for the user ("Esc", "mouse"). */
  readonly channels: string[]
  end(): Promise<void>
}

/**
 * True when the app sees the pointer. Without that feed a mouse move cannot stop a job, so the
 * job does not start (it fails closed).
 */
export const canWatchPointer = (): boolean => {
  const source = getPointerSource()
  return source === 'kwin' || source === 'electron'
}

export async function startTakeBack(
  wayland: boolean,
  onStop: (why: 'esc' | 'mouse') => void
): Promise<TakeBack> {
  const watch = new PointerWatch()
  const channels = ['mouse']
  // The watch stays off until the controller calls `arm`: the user may have to click a dialog.
  const timer = setInterval(() => {
    const p: Point | null = getLastPointer()
    if (watch.sample(p, Date.now())) {
      log('agent', 'mouse take-back at', p, 'baseline', watch.baseline)
      onStop('mouse')
    }
  }, POLL_MS)
  const ends: (() => void | Promise<void>)[] = [() => clearInterval(timer)]

  try {
    if (wayland) {
      const esc = await bindPortalEscape(() => onStop('esc'))
      if (esc) {
        ends.push(esc)
        channels.push('Esc')
      }
    } else if (hasAccessibility(false)) {
      const off = await subscribeKeys({
        onKey: (type, code) => {
          if (type === 'down' && code === KEY_ESCAPE) onStop('esc')
        }
      })
      ends.push(off)
      channels.push('Esc')
    }
  } catch (e) {
    log('agent', 'Esc is not available:', (e as Error).message)
  }
  return {
    watch,
    channels,
    end: async () => {
      for (const end of ends) await Promise.resolve(end()).catch(() => undefined)
    }
  }
}

/** Bind Esc in a GlobalShortcuts session. Returns the function that closes it, or null. */
async function bindPortalEscape(onEsc: () => void): Promise<(() => Promise<void>) | null> {
  const V = (s: string, v: unknown): dbus.Variant => new dbus.Variant(s, v)
  await registerAppId()
  const bus = getBus()
  const obj = await bus.getProxyObject(
    'org.freedesktop.portal.Desktop',
    '/org/freedesktop/portal/desktop'
  )
  const gs = obj.getInterface('org.freedesktop.portal.GlobalShortcuts') as unknown as DBusIface
  const tag = `or_esc_${Date.now()}`

  let resp = portalRequest(bus, `${tag}_c`)
  await gs.CreateSession({
    handle_token: V('s', `${tag}_c`),
    session_handle_token: V('s', `openrobin_esc_${Date.now()}`)
  })
  const created = await resp
  if (created.code !== 0) return null
  const session = created.results['session_handle']?.value as string

  const onActivated = ((_s: string, id: string) => id === 'agent-stop' && onEsc()) as never
  const close = async (): Promise<void> => {
    gs.off('Activated', onActivated)
    try {
      const o = await bus.getProxyObject('org.freedesktop.portal.Desktop', session)
      await (o.getInterface('org.freedesktop.portal.Session') as unknown as DBusIface).Close()
    } catch (e) {
      log('agent', 'Esc session close failed:', (e as Error).message)
    }
  }
  gs.on('Activated', onActivated)

  // A throw here must not leave the session open or the listener attached (issue 7, N2).
  try {
    resp = portalRequest(bus, `${tag}_b`)
    await gs.BindShortcuts(
      session,
      [
        [
          'agent-stop',
          { description: V('s', 'Stop the OpenRobin agent'), preferred_trigger: V('s', 'Escape') }
        ]
      ],
      '',
      { handle_token: V('s', `${tag}_b`) }
    )
    const bound = await Promise.race([
      resp,
      new Promise<null>((r) => setTimeout(() => r(null), BIND_TIMEOUT_MS))
    ])
    if (!bound || bound.code !== 0) {
      await close()
      return null
    }
  } catch (e) {
    await close()
    throw e
  }
  return close
}
