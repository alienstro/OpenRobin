/** The record of an agent job, as the jobs window and the history show it. Text only. */
import { t } from './i18n'

export type JobStatus = 'starting' | 'running' | 'done' | 'failed' | 'stopped' | 'limit'
export type StepOutcome = 'ok' | 'denied' | 'blocked' | 'stopped' | 'error'
export type StopReason = 'button' | 'esc' | 'mouse' | 'tray' | 'hotkey' | 'quit'

/** A step as the jobs window and the history show it. Text only: never a screenshot. */
export interface StepRecord {
  n: number
  thought: string
  /** What the agent wanted to do, or the end. */
  action: string
  outcome: StepOutcome
  note?: string
}

export interface JobRecord {
  id: string
  task: string
  /** The name of the routine that started the job. Absent for a job that the user started. */
  routine?: string
  startedAt: number
  endedAt?: number
  status: JobStatus
  /** Why the job ended, for the user. */
  reason?: string
  steps: StepRecord[]
  tokens: number
  /** Cost in USD when OpenRouter reports it, else null. */
  costUsd: number | null
}

export interface JobLimits {
  maxSteps: number
  maxTokens: number
  maxCostUsd: number
}

/** The default caps of a job. The user can change them in the settings file. */
export const DEFAULT_LIMITS: JobLimits = { maxSteps: 25, maxTokens: 250_000, maxCostUsd: 1 }

/** The record of a job that failed before its first step: ended, with the reason (issue 7, N4). */
export const failedEarly = (rec: JobRecord, reason: string, now: number): JobRecord => ({
  ...rec,
  status: 'failed',
  reason,
  endedAt: now
})

/** The step number that the job card shows. It uses the limit of the running job (issue 7, N5). */
export const cardStep = (done: number, maxSteps: number): number => Math.min(done + 1, maxSteps)

/** The name of a job for the user. A routine job says which routine started it (issue 16, N3). */
export const jobTitle = (j: Pick<JobRecord, 'task' | 'routine'>): string =>
  j.routine ? t('job.routineTitle', { routine: j.routine, task: j.task }) : j.task

/** The record of a job that the app quit stopped, before the job could save its own end. */
export const stoppedByQuit = (rec: JobRecord, now: number): JobRecord => ({
  ...rec,
  status: 'stopped',
  reason: 'OpenRobin quit.',
  endedAt: now
})
