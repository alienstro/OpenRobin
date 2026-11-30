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
export async function registerAppId(): Promise<void> {
  const b = getBus()
  const obj = await b.getProxyObject(
    'org.freedesktop.portal.Desktop',
    '/org/freedesktop/portal/desktop'
  )
  const reg = obj.getInterface('org.freedesktop.host.portal.Registry') as unknown as DBusIface
  await reg.Register(APP_ID, {})
}
