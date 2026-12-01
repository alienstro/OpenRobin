/**
 * The history of agent jobs: one JSON file in the user data folder. It holds text only (the
 * task, the steps and the result). It never holds a screenshot. The newest job is first.
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { JobRecord, JobStatus, StepOutcome, StepRecord } from '../../shared/agent-job'

export const MAX_JOBS = 50
const MAX_STEPS_KEPT = 60

const STATUSES: JobStatus[] = ['starting', 'running', 'done', 'failed', 'stopped', 'limit']
const OUTCOMES: StepOutcome[] = ['ok', 'denied', 'blocked', 'stopped', 'error']
const str = (v: unknown, n: number): string => (typeof v === 'string' ? v.slice(0, n) : '')

/** Keep only the known fields of untrusted stored JSON. A job that was still running is lost. */
export function normalizeJobs(raw: unknown): JobRecord[] {
  if (!Array.isArray(raw)) return []
  const out: JobRecord[] = []
  for (const j of raw) {
    if (!j || typeof j !== 'object') continue
    const o = j as Record<string, unknown>
    const status = STATUSES.find((s) => s === o['status'])
    if (typeof o['id'] !== 'string' || typeof o['startedAt'] !== 'number' || !status) continue
    const steps: StepRecord[] = []
    for (const s of Array.isArray(o['steps']) ? (o['steps'] as unknown[]) : []) {
      const so = s as Record<string, unknown>
      const outcome = OUTCOMES.find((x) => x === so?.['outcome'])
      if (!outcome || typeof so['n'] !== 'number') continue
      const note = str(so['note'], 300)
      steps.push({
        n: so['n'],
        thought: str(so['thought'], 300),
        action: str(so['action'], 300),
        outcome,
        ...(note ? { note } : {})
      })
    }
    out.push({
      id: o['id'],
      task: str(o['task'], 500),
      ...(typeof o['routine'] === 'string' && o['routine']
        ? { routine: str(o['routine'], 100) }
        : {}),
      startedAt: o['startedAt'],
      ...(typeof o['endedAt'] === 'number' ? { endedAt: o['endedAt'] } : {}),
      status: o['endedAt'] === undefined ? 'stopped' : status,
      ...(o['reason'] !== undefined ? { reason: str(o['reason'], 300) } : {}),
      steps: steps.slice(-MAX_STEPS_KEPT),
      tokens: typeof o['tokens'] === 'number' ? o['tokens'] : 0,
      costUsd: typeof o['costUsd'] === 'number' ? o['costUsd'] : null
    })
  }
  return out.slice(0, MAX_JOBS)
}

export class JobHistory {
  private jobs: JobRecord[] = []
  private chain: Promise<void> = Promise.resolve()

  constructor(private readonly file: string) {}

  async load(): Promise<void> {
    try {
      this.jobs = normalizeJobs(JSON.parse(await readFile(this.file, 'utf8')))
    } catch {
      this.jobs = []
    }
  }

  list(): JobRecord[] {
    return this.jobs
  }

  /** Add a finished job, or replace the job with the same id. */
  put(job: JobRecord): void {
    this.jobs = [job, ...this.jobs.filter((j) => j.id !== job.id)].slice(0, MAX_JOBS)
    this.save()
  }

  clear(): void {
    this.jobs = []
    this.save()
  }

  /** Writes go one after the other, through a temp file, so a crash cannot cut the file. */
  private save(): void {
    const data = JSON.stringify(this.jobs)
    this.chain = this.chain
      .then(async () => {
        await mkdir(dirname(this.file), { recursive: true })
        await writeFile(`${this.file}.tmp`, data, { mode: 0o600 })
        await rename(`${this.file}.tmp`, this.file)
      })
      .catch(() => undefined)
  }

  /** Resolves when all writes are done. For the tests. */
  flush(): Promise<void> {
    return this.chain
  }
}
