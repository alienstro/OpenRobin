import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Routine } from '../src/shared/routines'

const m = vi.hoisted(() => ({
  jobRunning: false,
  answer: false,
  panel: false,
  pills: false,
  startJob: vi.fn(async (): Promise<string | null> => null),
  markRun: vi.fn(async (): Promise<void> => undefined),
  lastRun: {} as Record<string, string>,
  routines: [] as Routine[],
  showMorning: vi.fn(async () => 0),
  onboardingDone: true,
  morningEnabled: false
}))

vi.mock('../src/main/agent', () => ({
  isJobRunning: () => m.jobRunning,
  startJob: m.startJob
}))
vi.mock('../src/main/loop', () => ({ answerActive: () => m.answer }))
vi.mock('../src/main/panel', () => ({ panelInUse: () => m.panel, pillsShown: () => m.pills }))
vi.mock('../src/main/keystore', () => ({ getApiKey: () => 'key' }))
vi.mock('../src/main/log', () => ({ log: () => undefined }))
vi.mock('../src/main/settings-store', () => ({
  getSettings: () => ({
    onboardingDone: m.onboardingDone,
    morningEnabled: m.morningEnabled,
    morningTime: '09:00'
  })
}))
vi.mock('../src/main/routines/morning', () => ({ showMorning: m.showMorning }))
vi.mock('../src/main/routines/store', () => ({
  getRoutines: () => m.routines,
  getLastRun: (id: string) => m.lastRun[id],
  markRun: m.markRun
}))

import { markStartupDone, runRoutine, screenBusy, tick } from '../src/main/routines/scheduler'

const daily = (id: string, time: string): Routine => ({
  id,
  name: id,
  prompt: 'p',
  schedule: { kind: 'daily', time },
  enabled: true
})
const at = (h: number, min: number): Date => new Date(2026, 11, 1, h, min)

beforeEach(() => {
  m.jobRunning = m.answer = m.panel = m.pills = false
  m.onboardingDone = true
  m.morningEnabled = false
  m.routines = []
  m.lastRun = {}
  m.startJob.mockReset().mockResolvedValue(null)
  m.markRun.mockClear()
})

describe('scheduler tick', () => {
  it('starts a due daily routine and marks the day first', async () => {
    m.routines = [daily('a', '09:00')]
    await tick(at(9, 1))
    expect(m.markRun).toHaveBeenCalledWith('a', '2026-12-01')
    expect(m.startJob).toHaveBeenCalledOnce()
  })

  it('waits while an answer, a recording, the panel or the pills own the screen (S5)', async () => {
    m.routines = [daily('a', '09:00')]
    for (const key of ['jobRunning', 'answer', 'panel', 'pills'] as const) {
      m[key] = true
      expect(screenBusy()).toBe(true)
      await tick(at(9, 1))
      m[key] = false
    }
    expect(m.startJob).not.toHaveBeenCalled()
  })

  it('does nothing before the welcome tour is done', async () => {
    m.onboardingDone = false
    m.routines = [daily('a', '09:00')]
    await tick(at(9, 1))
    expect(m.startJob).not.toHaveBeenCalled()
  })

  it('S6: a startup routine that the user saved in this session does not run', async () => {
    m.routines = [{ ...daily('s', '09:00'), schedule: { kind: 'startup' } }]
    markStartupDone('s')
    await tick(at(14, 0))
    expect(m.startJob).not.toHaveBeenCalled()
  })
})

describe('runRoutine (S7)', () => {
  const r = daily('a', '09:00')
  it('a manual run never marks the day', async () => {
    await runRoutine(r, { manual: true })
    expect(m.markRun).not.toHaveBeenCalled()
  })
  it('a refused scheduled start clears the mark', async () => {
    m.lastRun = { a: '2026-11-30' }
    m.startJob.mockResolvedValue('Another job runs.')
    expect(await runRoutine(r, { day: '2026-12-01' })).toBe('Another job runs.')
    expect(m.markRun.mock.calls).toEqual([
      ['a', '2026-12-01'],
      ['a', '2026-11-30']
    ])
  })
})
