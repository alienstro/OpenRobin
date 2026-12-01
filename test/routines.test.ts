import { describe, expect, it } from 'vitest'
import {
  dailyDue,
  dayKey,
  dueDay,
  newRoutineId,
  normalizeRoutines,
  parseSuggestions,
  pickDue,
  type Routine
} from '../src/shared/routines'
import { DEFAULT_SETTINGS, normalizeSettings } from '../src/shared/settings'

const at = (h: number, m: number, day = 1): Date => new Date(2026, 11, day, h, m)
const r = (id: string, schedule: Routine['schedule'], enabled = true): Routine => ({
  id,
  name: id,
  prompt: 'do it',
  schedule,
  enabled
})

describe('daily schedule', () => {
  it('is not due before the time', () =>
    expect(dailyDue('09:00', at(8, 59), undefined)).toBe(false))
  it('is due at the time', () => expect(dailyDue('09:00', at(9, 0), undefined)).toBe(true))
  it('is due a little late, for an app that opened late', () =>
    expect(dailyDue('09:00', at(11, 30), undefined)).toBe(true))
  it('does not run far too late', () => expect(dailyDue('09:00', at(13, 0), undefined)).toBe(false))
  it('runs once a day', () => {
    expect(dailyDue('09:00', at(9, 5), dayKey(at(9, 0)))).toBe(false)
    expect(dailyDue('09:00', at(9, 5, 2), dayKey(at(9, 0, 1)))).toBe(true)
  })
})

describe('daily schedule across midnight (S9)', () => {
  it('runs a missed late-evening slot after midnight, for the day before', () => {
    const now = at(0, 20, 2)
    expect(dailyDue('23:30', now, undefined)).toBe(true)
    expect(dueDay('23:30', now, undefined)).toBe(dayKey(at(23, 30, 1)))
  })
  it('does not run it twice, and not when it is too late', () => {
    expect(dailyDue('23:30', at(0, 20, 2), dayKey(at(23, 30, 1)))).toBe(false)
    expect(dailyDue('23:30', at(3, 0, 2), undefined)).toBe(false)
  })
  it('a clock that goes back does not run a day again', () => {
    // It ran for day 2. The clock goes back to day 1 after the slot.
    expect(dailyDue('09:00', at(9, 30, 1), dayKey(at(9, 0, 2)))).toBe(false)
  })
})

describe('routine ids (S8)', () => {
  it('never gives the id of the morning suggestions', () => {
    expect(newRoutineId('Morning', new Set())).toBe('morning-2')
    expect(newRoutineId('Check mail', new Set(['check-mail']))).toBe('check-mail-2')
  })
  it('drops a saved routine with the id morning', () => {
    expect(
      normalizeRoutines([{ id: 'morning', name: 'M', prompt: 'p', schedule: { kind: 'startup' } }])
    ).toEqual([])
  })
})

describe('what runs now', () => {
  const base = {
    morning: { enabled: true, time: '09:00' },
    lastRun: (): string | undefined => undefined,
    startupDone: new Set<string>()
  }
  it('runs the morning suggestions first', () => {
    const due = pickDue({
      ...base,
      now: at(9, 1),
      routines: [r('a', { kind: 'daily', time: '09:00' })]
    })
    expect(due).toMatchObject({ kind: 'morning', day: dayKey(at(9, 1)) })
  })
  it('skips the morning suggestions when they are off', () => {
    const due = pickDue({
      ...base,
      morning: { enabled: false, time: '09:00' },
      now: at(9, 1),
      routines: [r('a', { kind: 'daily', time: '09:00' })]
    })
    expect(due).toMatchObject({ kind: 'routine' })
  })
  it('skips a disabled routine and runs a startup routine once', () => {
    const routines = [r('off', { kind: 'startup' }, false), r('s', { kind: 'startup' })]
    const b = { ...base, morning: { enabled: false, time: '09:00' }, now: at(7, 0), routines }
    expect(pickDue(b)).toMatchObject({ routine: { id: 's' } })
    expect(pickDue({ ...b, startupDone: new Set(['s']) })).toBeNull()
  })
})

describe('saved routines', () => {
  it('keeps good routines and drops bad ones', () => {
    const list = normalizeRoutines([
      { id: 'a', name: 'A', prompt: 'p', schedule: { kind: 'daily', time: '07:30' } },
      { id: 'a', name: 'dup', prompt: 'p', schedule: { kind: 'startup' } },
      { id: 'b', name: 'B', prompt: 'p', schedule: { kind: 'daily', time: '25:00' } },
      { id: 'c', name: '', prompt: 'p', schedule: { kind: 'startup' } },
      { id: 'D!', name: 'D', prompt: 'p', schedule: { kind: 'startup' } }
    ])
    expect(list.map((x) => x.id)).toEqual(['a'])
  })
  it('limits the count', () => {
    const many = Array.from({ length: 30 }, (_, i) => ({
      id: `r${i}`,
      name: 'n',
      prompt: 'p',
      schedule: { kind: 'startup' }
    }))
    expect(normalizeRoutines(many)).toHaveLength(10)
  })
  it('reads the settings of the morning suggestions', () => {
    expect(DEFAULT_SETTINGS.morningEnabled).toBe(false)
    expect(normalizeSettings({ morningTime: '06:15', morningEnabled: false })).toMatchObject({
      morningTime: '06:15',
      morningEnabled: false
    })
    expect(normalizeSettings({ morningTime: 'soon' }).morningTime).toBe('09:00')
  })
})

describe('suggestions of the model', () => {
  it('reads at most 3 short texts from a fenced reply', () => {
    const out = parseSuggestions('```json\n["a","b","b","c","d"]\n```')
    expect(out).toEqual(['a', 'b', 'c'])
  })
  it('gives nothing for a reply that is not an array of texts', () => {
    expect(parseSuggestions('no idea')).toEqual([])
    expect(parseSuggestions('[1,{"a":1},null]')).toEqual([])
    expect(parseSuggestions('["broken')).toEqual([])
  })
  it('cleans a suggestion to one short line', () => {
    const [s] = parseSuggestions(JSON.stringify(['a\nb‮ ' + 'x'.repeat(200)]))
    expect(s).toBeDefined()
    expect(s?.length).toBeLessThanOrEqual(80)
    expect(s).not.toMatch(/[\n‮]/)
  })
})
