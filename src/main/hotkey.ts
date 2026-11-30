import { globalShortcut } from 'electron'
import dbus from 'dbus-next'
import { log } from './log'
import { getBus, registerAppId, type DBusIface } from './dbus-types'

export type PttSource = 'portal' | 'globalShortcut'
export interface PttHandlers {
  onDown(source: PttSource): void
  onUp(source: PttSource): void
  /** The user asked for the text box (portal shortcut). */
  onAsk?(): void
}

const PORTAL = 'org.freedesktop.portal.Desktop'
const PATH = '/org/freedesktop/portal/desktop'
const SHORTCUT_ID = 'push-to-talk'
const ASK_ID = 'ask-typed'

/**
 * Wayland: xdg-desktop-portal GlobalShortcuts. Gives Activated (key down) and Deactivated (key up).
 * The user binds the actual key in System Settings > Shortcuts; `preferred_trigger` is only a hint.
 */
export async function startPortalHotkey(
  h: PttHandlers,
  preferred = 'CTRL+ALT+space',
  askPreferred = 'CTRL+ALT+a'
): Promise<void> {
  await registerAppId()
  const bus = getBus()
  const obj = await bus.getProxyObject(PORTAL, PATH)
  const gs = obj.getInterface('org.freedesktop.portal.GlobalShortcuts') as unknown as DBusIface
  const sender = bus.name.slice(1).replace(/\./g, '_')

  const request = (
    token: string
  ): Promise<{ code: number; results: Record<string, dbus.Variant> }> =>
    new Promise((resolve) => {
      const path = `/org/freedesktop/portal/desktop/request/${sender}/${token}`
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

  const V = (sig: string, v: unknown): dbus.Variant => new dbus.Variant(sig, v)

  const t1 = 'or_create'
  const resp1 = request(t1)
  await gs.CreateSession({
    handle_token: V('s', t1),
    session_handle_token: V('s', 'openrobin_session')
  })
  const r1 = await resp1
  if (r1.code !== 0) throw new Error(`CreateSession failed (${r1.code})`)
  const session = r1.results['session_handle']?.value as string
  log('hotkey', 'portal session', session)

  const t2 = 'or_bind'
  const resp2 = request(t2)
  await gs.BindShortcuts(
    session,
    [
      [
        SHORTCUT_ID,
        {
          description: V('s', 'OpenRobin push-to-talk (hold)'),
          preferred_trigger: V('s', preferred)
        }
      ],
      [
        ASK_ID,
        {
          description: V('s', 'OpenRobin: type a question'),
          preferred_trigger: V('s', askPreferred)
        }
      ]
    ],
    '',
    { handle_token: V('s', t2) }
  )
  const r2 = await resp2
  log(
    'hotkey',
    'BindShortcuts response',
    r2.code,
    JSON.stringify(r2.results, (_k, v) => (typeof v === 'bigint' ? Number(v) : v))
  )
  if (r2.code !== 0) throw new Error(`BindShortcuts failed/cancelled (${r2.code})`)

  gs.on(
    'Activated',
    ((_s: string, id: string) => id === SHORTCUT_ID && h.onDown('portal')) as never
  )
  gs.on('Activated', ((_s: string, id: string) => id === ASK_ID && h.onAsk?.()) as never)
  gs.on(
    'Deactivated',
    ((_s: string, id: string) => id === SHORTCUT_ID && h.onUp('portal')) as never
  )
}

/**
 * Fallback (X11/macOS): Electron's globalShortcut only fires on key-DOWN (no key-up), so
 * we emulate hold-to-talk with auto-repeat detection: while repeats keep arriving the key is down,
 * and ~600ms of silence means released. Imprecise; macOS phase will use a native key monitor.
 */
export function startGlobalShortcutHotkey(h: PttHandlers, accel = 'Control+Alt+Space'): boolean {
  let down = false
  let timer: NodeJS.Timeout | undefined
  const ok = globalShortcut.register(accel, () => {
    if (!down) {
      down = true
      h.onDown('globalShortcut')
    }
    clearTimeout(timer)
    timer = setTimeout(() => {
      down = false
      h.onUp('globalShortcut')
    }, 600)
  })
  log('hotkey', 'globalShortcut', accel, ok ? 'registered' : 'FAILED')
  return ok
}
