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
 * The handler of `before-quit`. The first quit waits for `shutdown`, then calls `exit`.
 * A quit that Chromium starts for SIGTERM or SIGINT ignores a second `app.quit()` and stalls for
 * 40 s or more, so the app must exit and not ask again (issue 15). A second quit goes through.
 */
export function makeQuitHandler(
  shutdown: () => Promise<void>,
  exit: () => void
): (e: { preventDefault(): void }) => void {
  let started = false
  return (e) => {
    if (started) return
    started = true
    e.preventDefault()
    void shutdown()
      .catch(() => undefined)
      .finally(exit)
  }
}
