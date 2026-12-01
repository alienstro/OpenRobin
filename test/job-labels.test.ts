import { afterEach, describe, expect, it } from 'vitest'
import { LOCALES, setLocale } from '../src/shared/i18n'
import { outcomeLabel, statusLabel } from '../src/shared/job-labels'
import type { JobRecord } from '../src/shared/agent-job'
import { readFileSync } from 'node:fs'

const STATUSES: JobRecord['status'][] = [
  'starting',
  'running',
  'done',
  'failed',
  'stopped',
  'limit'
]
const OUTCOMES: JobRecord['steps'][number]['outcome'][] = [
  'ok',
  'denied',
  'blocked',
  'stopped',
  'error'
]

afterEach(() => {
  delete LOCALES['xx']
  setLocale('en')
})

describe('job labels', () => {
  it('gives words, never a catalog key, for every status and outcome', () => {
    expect(statusLabel('done')).toBe('Done')
    for (const s of STATUSES) expect(statusLabel(s)).not.toMatch(/^jobs\./)
    for (const o of OUTCOMES) expect(outcomeLabel(o)).not.toMatch(/^jobs\./)
  })

  it('follows the language of the app', () => {
    LOCALES['xx'] = {
      code: 'xx',
      nativeName: 'Xx',
      modelName: 'Xxish',
      sttLanguage: 'xx',
      ttsVoice: 'xx_voice',
      catalog: { 'jobs.status.done': 'DONE-XX' }
    }
    setLocale('xx')
    expect(statusLabel('done')).toBe('DONE-XX')
  })

  it('is the only way the jobs window shows a status: the history badge uses it', () => {
    const src = readFileSync('src/renderer/jobs.ts', 'utf8')
    expect(src).not.toMatch(/LABEL\[/)
    expect(src.match(/statusLabel\(j\.status\)/g)).toHaveLength(2)
  })
})
