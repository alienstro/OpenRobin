/** The settings window talks to these handlers to add, remove and run routines. */
import { t } from '../../shared/i18n'
import type { RoutineDraft } from '../../shared/ipc'
import { MAX_ROUTINES, newRoutineId, normalizeRoutine, type Routine } from '../../shared/routines'
import { showMorning } from './morning'
import { markStartupDone, runRoutine, screenBusy } from './scheduler'
import { getRoutines, saveRoutines } from './store'

export const listRoutines = (): Routine[] => getRoutines()

export async function saveRoutine(d: RoutineDraft): Promise<string | null> {
  if (getRoutines().length >= MAX_ROUTINES) return t('routine.max', { max: MAX_ROUTINES })
  const r = normalizeRoutine({
    id: newRoutineId(String(d.name ?? ''), new Set(getRoutines().map((x) => x.id))),
    name: d.name,
    prompt: d.prompt,
    schedule: d.kind === 'startup' ? { kind: 'startup' } : { kind: 'daily', time: d.time },
    enabled: true
  })
  if (!r) return t('routine.invalid')
  await saveRoutines([...getRoutines(), r])
  // A routine that the user saves now waits for the next start (review S6).
  if (r.schedule.kind === 'startup') markStartupDone(r.id)
  return null
}

export const removeRoutine = (id: string): Promise<void> =>
  saveRoutines(getRoutines().filter((r) => r.id !== id))

export async function runNow(id: unknown): Promise<string | null> {
  const r = getRoutines().find((x) => x.id === id)
  return r ? runRoutine(r, { manual: true }) : t('routine.none')
}

export const morningNow = (): Promise<number> => showMorning(undefined, screenBusy)
