/**
 * The quit path. The app stops the job and closes the MCP servers before it exits (review S4).
 * This file has no Electron imports, so the unit tests can run it.
 */

/** Wait for `p`, but not longer than `ms`. A slow server must not hold the app open. */
export function within(p: Promise<unknown>, ms: number): Promise<void> {
  return new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms)
    p.then(
      () => undefined,
      () => undefined
    ).then(() => {
      clearTimeout(t)
      resolve()
    })
  })
}

/**
 * The handler of `before-quit`. The first quit waits for `shutdown`, then asks to quit again.
 * The second quit goes through.
 */
export function makeQuitHandler(
  shutdown: () => Promise<void>,
  quit: () => void
): (e: { preventDefault(): void }) => void {
  let started = false
  return (e) => {
    if (started) return
    started = true
    e.preventDefault()
    void shutdown()
      .catch(() => undefined)
      .finally(quit)
  }
}

/** After a signal, the app may take this long to quit by itself. Then it exits (issue 15). */
export const SIGNAL_EXIT_MS = 4000

/**
 * Quit on SIGTERM and SIGINT. Chromium runs its own quit path for a signal, and that path
 * waited 40 s on an idle app. The app now takes the same path as the tray item, and exits at
 * once when that path stalls.
 */
export function installSignalQuit(
  proc: Pick<NodeJS.Process, 'on'>,
  quit: () => void,
  exit: () => void
): void {
  let signalled = false
  const onSignal = (): void => {
    if (signalled) return exit()
    signalled = true
    quit()
    setTimeout(exit, SIGNAL_EXIT_MS).unref()
  }
  proc.on('SIGTERM', onSignal)
  proc.on('SIGINT', onSignal)
}
