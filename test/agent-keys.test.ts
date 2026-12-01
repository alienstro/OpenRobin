import { describe, expect, it } from 'vitest'
import { charKeysym, comboKeysyms, toStreamPoint } from '../src/shared/agent-keys'
import { DEFAULT_SETTINGS, normalizeSettings } from '../src/shared/settings'
import {
  cardStep,
  failedEarly,
  jobTitle,
  stoppedByQuit,
  type JobRecord
} from '../src/shared/agent-job'
import { normalizeJobs } from '../src/main/agent/history'
import { parseTaskCommand } from '../src/shared/agent-command'

describe('charKeysym', () => {
  it('keeps Latin-1 codes', () => {
    expect(charKeysym('a')).toBe(0x61)
    expect(charKeysym('é')).toBe(0xe9)
  })
  it('uses the Unicode range for other characters', () => {
    expect(charKeysym('€')).toBe(0x1000000 + 0x20ac)
    expect(charKeysym('日')).toBe(0x1000000 + 0x65e5)
  })
  it('turns a new line into Return and a tab into Tab', () => {
    expect(charKeysym('\n')).toBe(0xff0d)
    expect(charKeysym('\t')).toBe(0xff09)
  })
})

describe('comboKeysyms', () => {
  it('orders modifiers before the key', () => {
    expect(comboKeysyms({ modifiers: ['ctrl', 'shift'], key: 'a' })).toEqual({
      modifiers: [0xffe3, 0xffe1],
      key: 0x61
    })
    expect(comboKeysyms({ modifiers: [], key: 'Enter' }).key).toBe(0xff0d)
  })
})

describe('toStreamPoint', () => {
  const streams = [
    { node: 1, x: 0, y: 0, width: 1920, height: 1080 },
    { node: 2, x: 1920, y: -200, width: 1280, height: 800 }
  ]
  it('picks the stream that holds the point and subtracts its origin', () => {
    expect(toStreamPoint({ x: 2000, y: 0 }, streams)).toEqual({ node: 2, x: 80, y: 200 })
    expect(toStreamPoint({ x: 10, y: 10 }, streams)).toEqual({ node: 1, x: 10, y: 10 })
  })
  it('returns null for a point outside every stream', () => {
    expect(toStreamPoint({ x: -50, y: 5000 }, streams)).toBeNull()
  })
  it('returns null with no stream', () => {
    expect(toStreamPoint({ x: 1, y: 1 }, [])).toBeNull()
  })
})

describe('agent settings', () => {
  it('keeps the caps inside safe bounds', () => {
    const s = normalizeSettings({ agentMaxSteps: 0, agentMaxTokens: 1e12, agentMaxCostUsd: -3 })
    expect(s.agentMaxSteps).toBe(1)
    expect(s.agentMaxTokens).toBe(2_000_000)
    expect(s.agentMaxCostUsd).toBe(0.05)
  })
  it('uses the defaults for a wrong type', () => {
    const s = normalizeSettings({ agentMaxSteps: 'many' })
    expect(s.agentMaxSteps).toBe(DEFAULT_SETTINGS.agentMaxSteps)
  })
})

describe('job history file', () => {
  it('keeps text fields only and marks an unfinished job as stopped', () => {
    const jobs = normalizeJobs([
      {
        id: 'a',
        task: 'rename files',
        startedAt: 1,
        status: 'running',
        steps: [
          { n: 1, thought: 't', action: 'Click', outcome: 'ok', screenshot: 'data:image/png' }
        ],
        tokens: 5,
        costUsd: null,
        extra: 'x'
      },
      { nonsense: true },
      'x'
    ])
    expect(jobs).toHaveLength(1)
    expect(jobs[0]?.status).toBe('stopped')
    expect(JSON.stringify(jobs)).not.toContain('screenshot')
    expect(JSON.stringify(jobs)).not.toContain('extra')
  })
  it('keeps the routine name, and adds none to a job that the user started', () => {
    const base = { task: 't', startedAt: 1, endedAt: 2, status: 'done', steps: [], tokens: 0 }
    const jobs = normalizeJobs([
      { ...base, id: 'r', routine: 'QA daily' },
      { ...base, id: 'm' },
      { ...base, id: 'bad', routine: 5 }
    ])
    expect(jobs[0]?.routine).toBe('QA daily')
    expect(jobs[1]).not.toHaveProperty('routine')
    expect(jobs[2]).not.toHaveProperty('routine')
  })
  it('returns nothing for a wrong file', () => {
    expect(normalizeJobs({})).toEqual([])
  })
})

describe('job record helpers (issue 7)', () => {
  const rec: JobRecord = {
    id: 'a',
    task: 't',
    startedAt: 1,
    status: 'starting',
    steps: [],
    tokens: 0,
    costUsd: null
  }
  it('failedEarly ends the record with the reason', () => {
    const r = failedEarly(rec, 'no watch', 9)
    expect(r).toMatchObject({ status: 'failed', reason: 'no watch', endedAt: 9, id: 'a' })
  })
  it('stoppedByQuit ends the record as stopped', () => {
    expect(stoppedByQuit(rec, 7)).toMatchObject({ status: 'stopped', endedAt: 7, id: 'a' })
  })
  it('jobTitle names the routine, and only for a routine job', () => {
    expect(jobTitle({ task: 'tidy', routine: 'QA daily' })).toBe('Routine QA daily: tidy')
    expect(jobTitle({ task: 'tidy' })).toBe('tidy')
  })
  it('cardStep uses the limit that it gets, and never passes it', () => {
    expect(cardStep(0, 20)).toBe(1)
    expect(cardStep(5, 20)).toBe(6)
    expect(cardStep(20, 20)).toBe(20)
  })
})

describe('parseTaskCommand', () => {
  it('reads the task of /do, /task and /agent', () => {
    expect(parseTaskCommand('/do rename the files')).toBe('rename the files')
    expect(parseTaskCommand('  /TASK fill the form ')).toBe('fill the form')
    expect(parseTaskCommand('/agent x')).toBe('x')
  })
  it('leaves a normal question alone', () => {
    expect(parseTaskCommand('how do I do this?')).toBeNull()
    expect(parseTaskCommand('/do')).toBeNull()
    expect(parseTaskCommand('/doing it')).toBeNull()
  })
})
