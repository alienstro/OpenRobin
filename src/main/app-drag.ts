/** The drag of the running OpenRobin.app into the macOS Screen Recording list (ADR 0005). */
import { resolve } from 'node:path'
import { log } from './log'

/** The `.app` folder of `X.app/Contents/MacOS/X`, or null when `execPath` is not in one. */
export function appBundlePath(execPath: string): string | null {
  const bundle = resolve(execPath, '../../..')
  return bundle.endsWith('.app') ? bundle : null
}

/** The app file that this run can drag, or null. Only a packaged Mac app has one. */
export function draggableApp(run: {
  platform: string
  packaged: boolean
  execPath: string
}): string | null {
  return run.platform === 'darwin' && run.packaged ? appBundlePath(run.execPath) : null
}

/** Start the file drag. Returns false when it cannot start. macOS needs a non-empty icon. */
export function startAppDrag<I extends { isEmpty(): boolean }>(
  bundle: string | null,
  loadIcon: () => I,
  start: (item: { file: string; icon: I }) => void
): boolean {
  if (!bundle) return false
  try {
    const icon = loadIcon()
    if (icon.isEmpty()) {
      log('onboarding', 'the drag icon is empty')
      return false
    }
    start({ file: bundle, icon })
    return true
  } catch (e) {
    log('onboarding', 'could not start the app drag:', (e as Error).message)
    return false
  }
}
