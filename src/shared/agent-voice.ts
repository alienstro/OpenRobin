/**
 * A spoken answer to the approval prompt of an agent job (ADR 0015). Only the whole phrase
 * counts, so "allow me to ask something" stays a question and never allows an action.
 */
import type { AgentCardAction } from './ipc'
import { spokenPhrase } from './walkthrough'

const ANSWERS: Record<AgentCardAction, ReadonlySet<string>> = {
  once: new Set([
    'allow',
    'allow once',
    'allow it',
    'yes',
    'yes do it',
    'do it',
    'go ahead',
    'ok',
    'okay'
  ]),
  job: new Set([
    'allow all',
    'allow for this job',
    'allow for the job',
    'yes to all',
    'always allow'
  ]),
  deny: new Set(['deny', 'no', 'dont', 'dont do it', 'skip']),
  stop: new Set(['stop', 'stop the job', 'cancel', 'never mind', 'nevermind'])
}

export function approvalIntent(text: string): AgentCardAction | null {
  const phrase = spokenPhrase(text)
  for (const [action, words] of Object.entries(ANSWERS) as [
    AgentCardAction,
    ReadonlySet<string>
  ][]) {
    if (words.has(phrase)) return action
  }
  return null
}
