import dbus from 'dbus-next'

/** dbus-next ships loose typings; these are the bits we rely on. */
export type BusExt = dbus.MessageBus & {
  name: string
  _addMatch(match: string): Promise<void>
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type DBusIface = Record<string, (...args: any[]) => Promise<any>> & {
  on(signal: string, cb: (...args: never[]) => void): void
}

export const APP_ID = 'dev.openrobin.OpenRobin'

let bus: BusExt | null = null

/** One shared session-bus connection (the portal ties app identity to the connection). */
export function getBus(): BusExt {
  bus ??= dbus.sessionBus() as BusExt
  return bus
}

/**
 * Host apps (not Flatpak) have no app id, and the GlobalShortcuts portal refuses them
 * ("An app id is required"). xdg-desktop-portal >= 1.19 has a Registry interface for this.
 * Needs dev.openrobin.OpenRobin.desktop installed (see scripts/install-desktop-entry.sh).
 */
let registered: Promise<void> | null = null
export function registerAppId(): Promise<void> {
  // One connection can register only once. The hotkeys, the agent input and Esc share it.
  registered ??= register().catch((e) => {
    registered = null
    throw e
  })
  return registered
}

async function register(): Promise<void> {
  const b = getBus()
  const obj = await b.getProxyObject(
    'org.freedesktop.portal.Desktop',
    '/org/freedesktop/portal/desktop'
  )
  const reg = obj.getInterface('org.freedesktop.host.portal.Registry') as unknown as DBusIface
  await reg.Register(APP_ID, {})
}

/**
 * Wait for the Response signal of a portal request. Call it BEFORE the method that starts the
 * request, with the same `handle_token`, so the answer cannot arrive before the listener.
 */
export function portalRequest(
  bus: BusExt,
  token: string
): Promise<{ code: number; results: Record<string, dbus.Variant> }> {
  const sender = bus.name.slice(1).replace(/\./g, '_')
  const path = `/org/freedesktop/portal/desktop/request/${sender}/${token}`
  return new Promise((resolve) => {
    void bus._addMatch(`type='signal',interface='org.freedesktop.portal.Request',path='${path}'`)
    const onMsg = (msg: dbus.Message): void => {
      if (msg.path === path && msg.member === 'Response') {
        bus.removeListener('message', onMsg)
        const [code, results] = msg.body as [number, Record<string, dbus.Variant>]
        resolve({ code, results })
      }
    }
    bus.on('message', onMsg)
  })
}
