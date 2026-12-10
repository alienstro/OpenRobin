import { describe, expect, it } from 'vitest'
import { approvalIntent } from '../src/shared/agent-voice'

describe('approvalIntent', () => {
  it.each([
    ['Allow.', 'once'],
    ['yes', 'once'],
    ['Robin, go ahead', 'once'],
    ['allow all', 'job'],
    ['Allow for this job.', 'job'],
    ['no', 'deny'],
    ['Deny', 'deny'],
    ["Don't do it.", 'deny'],
    ['stop', 'stop'],
    ['cancel', 'stop']
  ])('maps %j to %s', (text, want) => {
    expect(approvalIntent(text)).toBe(want)
  })

  it.each(['allow me to ask something', 'what is this', 'yes but click the other one', ''])(
    'gives null for %j',
    (text) => {
      expect(approvalIntent(text)).toBeNull()
    }
  )
})
