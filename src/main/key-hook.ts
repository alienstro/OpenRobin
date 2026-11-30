/**
 * One shared global key listener (the optional `uiohook-napi` module). The double-tap trigger
 * and the macOS push-to-talk chord both use it. The hook starts with the first subscriber and
 * stops with the last one. X11 and macOS only: native Wayland gives apps no global key events.
 */
import { log } from './log'

export interface KeyListener {
  onKey?(type: 'down' | 'up', keycode: number): void
  onClick?(): void
}

interface Hook {
  on(event: 'keydown' | 'keyup', cb: (e: { keycode: number }) => void): void
  on(event: 'click', cb: () => void): void
  removeAllListeners(): void
  start(): void
  stop(): void
}

const listeners = new Set<KeyListener>()
let hook: Hook | null = null
let loading: Promise<Hook> | null = null

async function loadHook(): Promise<Hook> {
  const mod = (await import('uiohook-napi')) as unknown as { uIOhook: Hook }
  const h = mod.uIOhook
  h.on('keydown', (e) => listeners.forEach((l) => l.onKey?.('down', e.keycode)))
  h.on('keyup', (e) => listeners.forEach((l) => l.onKey?.('up', e.keycode)))
  h.on('click', () => listeners.forEach((l) => l.onClick?.()))
  h.start()
  return h
}

/** Add a listener and start the hook if needed. Throws when the module cannot start. */
export async function subscribeKeys(listener: KeyListener): Promise<() => void> {
  listeners.add(listener)
  try {
    loading ??= loadHook()
    hook = await loading
  } catch (e) {
    listeners.delete(listener)
    loading = null
    throw e
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size > 0 || !hook) return
    try {
      hook.removeAllListeners()
      hook.stop()
    } catch (e) {
      log('key-hook', 'stop failed:', (e as Error).message)
    }
    hook = null
    loading = null
  }
}
