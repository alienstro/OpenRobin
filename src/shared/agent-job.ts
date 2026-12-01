/** The record of an agent job, as the jobs window and the history show it. Text only. */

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
