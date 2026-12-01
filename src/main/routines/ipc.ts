/** The settings window talks to these handlers to add, remove and run routines. */
import type { RoutineDraft } from '../../shared/ipc'
import { MAX_ROUTINES, normalizeRoutine, type Routine } from '../../shared/routines'
import { showMorning } from './morning'
import { runRoutine, screenBusy } from './scheduler'
import { getRoutines, saveRoutines } from './store'

export const listRoutines = (): Routine[] => getRoutines()

function newId(name: string): string {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 20) || 'routine'
  const taken = new Set(getRoutines().map((r) => r.id))
  for (let i = 1; ; i++) {
    const id = i === 1 ? base : `${base}-${i}`
    if (!taken.has(id)) return id
  }
}

export async function saveRoutine(d: RoutineDraft): Promise<string | null> {
  if (getRoutines().length >= MAX_ROUTINES) return `You can save up to ${MAX_ROUTINES} routines.`
  const r = normalizeRoutine({
    id: newId(String(d.name ?? '')),
    name: d.name,
    prompt: d.prompt,
    schedule: d.kind === 'startup' ? { kind: 'startup' } : { kind: 'daily', time: d.time },
    enabled: true
  })
  if (!r) return 'Write a name, a prompt and a time (HH:MM).'
  await saveRoutines([...getRoutines(), r])
  return null
}

export const removeRoutine = (id: string): Promise<void> =>
  saveRoutines(getRoutines().filter((r) => r.id !== id))

export async function runNow(id: unknown): Promise<string | null> {
  const r = getRoutines().find((x) => x.id === id)
  return r ? runRoutine(r) : 'That routine does not exist.'
}

export const morningNow = (): Promise<number> => showMorning(undefined, screenBusy)
