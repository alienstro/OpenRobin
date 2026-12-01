/**
 * Routines and morning suggestions: the saved routines, the schedule rules and the reader of the
 * model's suggestions. No Electron imports, so the unit tests can run it. Design: docs/routines.md.
 */
import { oneLine } from './mcp'

export type Schedule = { kind: 'daily'; time: string } | { kind: 'startup' }

/** A saved routine. A run is an agent job with this prompt, behind the same approval gate. */
export interface Routine {
  id: string
  name: string
  prompt: string
  schedule: Schedule
  enabled: boolean
}

export const MAX_ROUTINES = 10
export const MAX_ROUTINE_PROMPT = 500
export const MAX_SUGGESTIONS = 3
const MAX_SUGGESTION_CHARS = 80
/** A daily routine that the app missed starts late only within this time. */
export const MAX_LATE_MINUTES = 180
export const ID = /^[a-z0-9][a-z0-9-]{0,23}$/
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/

export const isTime = (t: unknown): t is string => typeof t === 'string' && TIME.test(t)

export function normalizeRoutines(raw: unknown): Routine[] {
  if (!Array.isArray(raw)) return []
  const out: Routine[] = []
  for (const item of raw) {
    const r = normalizeRoutine(item)
    if (r && !out.some((o) => o.id === r.id)) out.push(r)
    if (out.length >= MAX_ROUTINES) break
  }
  return out
}

export function normalizeRoutine(raw: unknown): Routine | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const id = typeof o['id'] === 'string' && ID.test(o['id']) ? o['id'] : ''
  const name = oneLine(o['name'], 40)
  // The prompt is the own text of the user, so it keeps `<` (oneLine would change it).
  const prompt =
    typeof o['prompt'] === 'string'
      ? o['prompt']
          .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\s]+/gu, ' ')
          .trim()
          .slice(0, MAX_ROUTINE_PROMPT)
      : ''
  const s = o['schedule'] as Record<string, unknown> | undefined
  let schedule: Schedule | null = null
  if (s?.['kind'] === 'startup') schedule = { kind: 'startup' }
  else if (s?.['kind'] === 'daily' && isTime(s['time']))
    schedule = { kind: 'daily', time: s['time'] }
  if (!id || !name || !prompt || !schedule) return null
  return { id, name, prompt, schedule, enabled: o['enabled'] !== false }
}

/** The local day as "YYYY-MM-DD". */
export const dayKey = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

const minutesOf = (time: string): number => Number(time.slice(0, 2)) * 60 + Number(time.slice(3))

/**
 * True when a daily run is due now: the time has passed today, the run is not late by more than
 * MAX_LATE_MINUTES, and it did not run today. A routine never runs twice in one day.
 */
export function dailyDue(time: string, now: Date, lastRunDay: string | undefined): boolean {
  if (lastRunDay === dayKey(now)) return false
  const late = now.getHours() * 60 + now.getMinutes() - minutesOf(time)
  return late >= 0 && late <= MAX_LATE_MINUTES
}

/** The suggestions of the model: a JSON array of short texts. Anything else gives an empty list. */
export function parseSuggestions(text: string): string[] {
  const start = text.indexOf('[')
  const end = text.lastIndexOf(']')
  if (start < 0 || end < start) return []
  let raw: unknown
  try {
    raw = JSON.parse(text.slice(start, end + 1))
  } catch {
    return []
  }
  if (!Array.isArray(raw)) return []
  const out: string[] = []
  for (const item of raw) {
    const t = oneLine(item, MAX_SUGGESTION_CHARS)
    if (t && !out.includes(t)) out.push(t)
    if (out.length >= MAX_SUGGESTIONS) break
  }
  return out
}

export type Due = { kind: 'morning' } | { kind: 'routine'; routine: Routine }

/**
 * What runs now, or null. One thing at a time: the morning suggestions come first. The morning
 * suggestions use the id `morning` in `lastRun`.
 */
export function pickDue(input: {
  now: Date
  morning: { enabled: boolean; time: string }
  routines: Routine[]
  lastRun: (id: string) => string | undefined
  startupDone: ReadonlySet<string>
}): Due | null {
  const { now, morning, routines, lastRun, startupDone } = input
  if (morning.enabled && dailyDue(morning.time, now, lastRun('morning'))) return { kind: 'morning' }
  for (const routine of routines) {
    if (!routine.enabled) continue
    const due =
      routine.schedule.kind === 'daily'
        ? dailyDue(routine.schedule.time, now, lastRun(routine.id))
        : !startupDone.has(routine.id)
    if (due) return { kind: 'routine', routine }
  }
  return null
}
