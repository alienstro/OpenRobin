import { globalShortcut } from 'electron'
import dbus from 'dbus-next'
import { log } from './log'
import { getBus, registerAppId, type DBusIface } from './dbus-types'

export type PttSource = 'portal' | 'globalShortcut' | 'keyhook'
export interface PttHandlers {
  onDown(source: PttSource): void
  onUp(source: PttSource): void
  /** The user asked for the text box (portal shortcut). */
  onAsk?(): void
}

export interface PortalShortcut {
  id: string
  description: string
  /** The keys that the user bound, as the desktop shows them ("Ctrl+Alt+Space"), or ''. */
  trigger: string
}

/** What the tour needs from the portal after it bound the shortcuts. */
interface PortalHandle {
  list(): Promise<PortalShortcut[]>
  /** Opens the system dialog to change the keys. Needs portal version 2. */
  configure(): Promise<void>
}
let portalHandle: PortalHandle | null = null

/** The shortcuts that the portal holds for OpenRobin. Empty when the portal is not in use. */
export const listPortalShortcuts = async (): Promise<PortalShortcut[]> =>
  portalHandle ? portalHandle.list() : []

/** Ask the desktop to show its shortcut editor. Resolves to false when it cannot. */
export async function configurePortalShortcuts(): Promise<boolean> {
  if (!portalHandle) return false
  try {
    await portalHandle.configure()
    return true
  } catch (e) {
    log('hotkey', 'ConfigureShortcuts failed:', (e as Error).message)
    return false
  }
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

  const openSession = async (token: string, name: string): Promise<string> => {
    const resp = request(token)
    await gs.CreateSession({
      handle_token: V('s', token),
      session_handle_token: V('s', name)
    })
    const r = await resp
    if (r.code !== 0) throw new Error(`CreateSession failed (${r.code})`)
    return r.results['session_handle']?.value as string
  }

  const bind = async (
    session: string,
    token: string,
    id: string,
    description: string,
    trigger: string
  ): Promise<number> => {
    const resp = request(token)
    await gs.BindShortcuts(
      session,
      [[id, { description: V('s', description), preferred_trigger: V('s', trigger) }]],
      '',
      { handle_token: V('s', token) }
    )
    const r = await resp
    log(
      'hotkey',
      `BindShortcuts ${id} response`,
      r.code,
      JSON.stringify(r.results, (_k, v) => (typeof v === 'bigint' ? Number(v) : v))
    )
    return r.code
  }

  let askSession = ''
  const session = await openSession('or_create', 'openrobin_session')
  log('hotkey', 'portal session', session)
  const code = await bind(
    session,
    'or_bind',
    SHORTCUT_ID,
    'OpenRobin push-to-talk (hold)',
    preferred
  )
  if (code !== 0) throw new Error(`BindShortcuts failed/cancelled (${code})`)

  // The ask shortcut has its own session. A dialog or a refusal for it cannot touch push-to-talk.
  void (async () => {
    const ask = await openSession('or_create_ask', 'openrobin_ask_session')
    askSession = ask
    await bind(ask, 'or_bind_ask', ASK_ID, 'OpenRobin: type a question', askPreferred)
  })().catch((e) => log('hotkey', 'ask shortcut not bound:', (e as Error).message))

  portalHandle = {
    async list() {
      const out: PortalShortcut[] = []
      for (const [i, handle] of [session, askSession].entries()) {
        if (!handle) continue
        const token = `or_list_${i}_${Date.now()}`
        const resp = request(token)
        await gs.ListShortcuts(handle, { handle_token: V('s', token) })
        const r = await resp
        const list = (r.results['shortcuts']?.value ?? []) as [
          string,
          Record<string, dbus.Variant>
        ][]
        for (const [id, props] of list) {
          out.push({
            id,
            description: String(props['description']?.value ?? id),
            trigger: String(props['trigger_description']?.value ?? '')
          })
        }
      }
      return out
    },
    async configure() {
      await gs.ConfigureShortcuts(session, '', {})
    }
  }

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
