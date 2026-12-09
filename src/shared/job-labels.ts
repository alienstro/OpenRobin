import type { JobRecord } from './agent-job'
import { t, type MessageKey } from './i18n'

const STATUS = {
  starting: 'jobs.status.starting',
  running: 'jobs.status.running',
  done: 'jobs.status.done',
  failed: 'jobs.status.failed',
  stopped: 'jobs.status.stopped',
  limit: 'jobs.status.limit'
} as const satisfies Record<JobRecord['status'], MessageKey>

const OUTCOME = {
  ok: 'jobs.outcome.ok',
  denied: 'jobs.outcome.denied',
  blocked: 'jobs.outcome.blocked',
  stopped: 'jobs.outcome.stopped',
  error: 'jobs.outcome.error'
} as const satisfies Record<JobRecord['steps'][number]['outcome'], MessageKey>

/** The words of a job status in the language of the app. Use it for every place that shows a status. */
export const statusLabel = (status: JobRecord['status']): string => t(STATUS[status])
export const outcomeLabel = (outcome: JobRecord['steps'][number]['outcome']): string =>
  t(OUTCOME[outcome])

/** The mark of a step in the jobs window: a check mark only for a step that ran (issue 31). */
export const stepMark = (outcome: JobRecord['steps'][number]['outcome']): 'check' | 'cross' =>
  outcome === 'ok' ? 'check' : 'cross'

/** The text before and after the action in a permission question, in the language of the app. */
export function questionParts(): [string, string] {
  // A NUL cannot be in a catalog text, so it marks the place of {action}.
  const [before = '', after = ''] = t('jobs.askAllow', { action: '\0' }).split('\0')
  return [before, after]
}
