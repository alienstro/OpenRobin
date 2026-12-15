/**
 * Binds the user's push-to-talk and ask-box keys again after Save (ADR 0019).
 * This file has no Electron imports, so the unit tests can run it.
 */
import { chordProblem, resolveAsk, resolvePtt, type ChordProblem } from '../shared/chord'
import type { Settings } from '../shared/settings'

export interface KeyBinder {
  /** Bind push-to-talk to the stored keys. False when the OS refuses them. */
  bindPtt(keys: readonly string[]): Promise<boolean>
  /** Bind the ask box from the settings. `ok` is false when the OS refuses the keys. */
  bindAsk(s: Settings): Promise<{ status: string; ok: boolean }>
  /** Let the ask-box keys go. */
  releaseAsk(): void
}

const same = (a: readonly string[], b: readonly string[]): boolean => a.join('+') === b.join('+')

/**
 * The check of the main process. `hook` is true when the macOS key hook is the path.
 * It checks push-to-talk only when its keys change, so a stored hook chord never blocks a save.
 */
export function keysProblem(prev: Settings, s: Settings, hook: boolean): ChordProblem | null {
  const changed = !same(prev.pttKeys, s.pttKeys) && s.pttKeys.length
  const ptt = changed ? chordProblem(s.pttKeys, { modifierOnly: hook }) : null
  if (ptt) return ptt
  if (s.typedTrigger !== 'custom') return null
  return chordProblem(resolveAsk(s.askKeys), {
    modifierOnly: false,
    other: resolvePtt(s.pttKeys, hook)
  })
}

/**
 * Bind the keys of `next`. When the OS refuses a chord, bind the keys of `prev` again and
 * return false: the old keys stay active.
 */
export async function rebindKeys(prev: Settings, next: Settings, b: KeyBinder): Promise<boolean> {
  const pttChanged = !same(prev.pttKeys, next.pttKeys)
  // The old ask keys go first: the new push-to-talk keys can be the old ask keys (a swap).
  b.releaseAsk()
  if (pttChanged && !(await b.bindPtt(next.pttKeys))) {
    await b.bindPtt(prev.pttKeys)
    await b.bindAsk(prev)
    return false
  }
  if ((await b.bindAsk(next)).ok) return true
  if (pttChanged) await b.bindPtt(prev.pttKeys)
  await b.bindAsk(prev)
  return false
}
