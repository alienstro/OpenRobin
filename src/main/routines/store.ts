/** The saved routines and the day of the last run of each one. Text only. */
import { app } from 'electron'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { normalizeRoutines, type Routine } from '../../shared/routines'

let routines: Routine[] = []
/** id -> local day ("YYYY-MM-DD") of the last run. The id `morning` is the morning suggestions. */
let lastRun: Record<string, string> = {}

const dir = (): string => app.getPath('userData')

export async function loadRoutines(): Promise<void> {
  try {
    routines = normalizeRoutines(JSON.parse(await readFile(join(dir(), 'routines.json'), 'utf8')))
  } catch {
    routines = []
  }
  try {
    const raw: unknown = JSON.parse(await readFile(join(dir(), 'routines-state.json'), 'utf8'))
    lastRun = {}
    if (raw && typeof raw === 'object') {
      for (const [k, v] of Object.entries(raw)) if (typeof v === 'string') lastRun[k] = v
    }
  } catch {
    lastRun = {}
  }
}

export const getRoutines = (): Routine[] => routines
export const getLastRun = (id: string): string | undefined => lastRun[id]

export async function saveRoutines(next: Routine[]): Promise<void> {
  routines = normalizeRoutines(next)
  await mkdir(dir(), { recursive: true })
  await writeFile(join(dir(), 'routines.json'), JSON.stringify(routines, null, 2), { mode: 0o600 })
}

/** Remember the run before it starts, so a crash cannot make it run twice in one day. */
export async function markRun(id: string, day: string | undefined): Promise<void> {
  if (day === undefined) delete lastRun[id]
  else lastRun[id] = day
  await mkdir(dir(), { recursive: true })
  await writeFile(join(dir(), 'routines-state.json'), JSON.stringify(lastRun), { mode: 0o600 })
}
