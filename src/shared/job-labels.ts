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
