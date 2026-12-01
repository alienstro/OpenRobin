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
/** The `lastRun` key of the morning suggestions. No routine may use it (review S8). */
export const MORNING_ID = 'morning'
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
  if (!id || id === MORNING_ID || !name || !prompt || !schedule) return null
  return { id, name, prompt, schedule, enabled: o['enabled'] !== false }
}

/** The local day as "YYYY-MM-DD". */
export const dayKey = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

const minutesOf = (time: string): number => Number(time.slice(0, 2)) * 60 + Number(time.slice(3))

/**
 * The day of the daily slot that is due now, or null. The slot of today is due from its time. The
 * slot of yesterday stays due after midnight, so a late-evening run is not lost (review S9). A
 * slot is late by at most MAX_LATE_MINUTES, and a day that ran never runs again. A `lastRunDay`
 * after the slot (a clock that went back) also counts as done.
 */
export function dueDay(time: string, now: Date, lastRunDay: string | undefined): string | null {
  const nowMin = now.getHours() * 60 + now.getMinutes()
  const slot = minutesOf(time)
  const late = nowMin >= slot ? nowMin - slot : nowMin + 24 * 60 - slot
  if (late > MAX_LATE_MINUTES) return null
  const day = new Date(now)
  if (nowMin < slot) day.setDate(day.getDate() - 1)
  const key = dayKey(day)
  return lastRunDay !== undefined && lastRunDay >= key ? null : key
}

export const dailyDue = (time: string, now: Date, lastRunDay: string | undefined): boolean =>
  dueDay(time, now, lastRunDay) !== null

/** The id of a routine from its name. It skips the taken ids and the reserved `morning`. */
export function newRoutineId(name: string, taken: ReadonlySet<string>): string {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 20) || 'routine'
  for (let i = 1; ; i++) {
    const id = i === 1 ? base : `${base}-${i}`
    if (id !== MORNING_ID && !taken.has(id)) return id
  }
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

/** What is due. `day` is the day to write in `lastRun`: it can be yesterday after midnight. */
export type Due =
  { kind: 'morning'; day: string } | { kind: 'routine'; routine: Routine; day: string }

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
  const m = morning.enabled ? dueDay(morning.time, now, lastRun(MORNING_ID)) : null
  if (m) return { kind: 'morning', day: m }
  for (const routine of routines) {
    if (!routine.enabled) continue
    const day =
      routine.schedule.kind === 'daily'
        ? dueDay(routine.schedule.time, now, lastRun(routine.id))
        : startupDone.has(routine.id)
          ? null
          : dayKey(now)
    if (day) return { kind: 'routine', routine, day }
  }
  return null
}
