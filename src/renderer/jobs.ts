import type { JobRecord } from '../shared/agent-job'
import type { JobsSnapshot } from '../shared/ipc'

const byId = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T
const form = byId<HTMLFormElement>('new')
const task = byId<HTMLInputElement>('task')
const start = byId<HTMLButtonElement>('start')
const blocked = byId<HTMLParagraphElement>('blocked')

const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls = '',
  text = ''
): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text) e.textContent = text
  return e
}

const LABEL: Record<JobRecord['status'], string> = {
  starting: 'Starting',
  running: 'Running',
  done: 'Done',
  failed: 'Failed',
  stopped: 'Stopped',
  limit: 'Limit reached'
}

function stepList(job: JobRecord): HTMLOListElement {
  const ol = el('ol', 'steps')
  for (const s of job.steps) {
    const li = el('li')
    li.append(
      el('span', 'step-action', `${s.n}. ${s.action} `),
      el('span', `out-${s.outcome}`, `(${s.outcome})`)
    )
    if (s.thought) li.append(el('div', 'step-note', s.thought))
    if (s.note) li.append(el('div', 'step-note', s.note))
    ol.append(li)
  }
  return ol
}

const meta = (j: JobRecord): string => {
  const cost =
    j.costUsd !== null
      ? ` · $${j.costUsd.toFixed(3)}`
      : j.tokens > 0
        ? ' · cost not reported (the token limit applies)'
        : ''
  return `${j.steps.length} steps · ${j.tokens.toLocaleString()} tokens${cost}`
}

function render(s: JobsSnapshot): void {
  start.disabled = !s.ready || !!s.current
  task.disabled = !!s.current
  blocked.hidden = !s.blocked
  blocked.textContent = s.blocked

  const live = byId('current')
  live.hidden = !s.current
  if (s.current) {
    const j = s.current
    byId('live-status').textContent = LABEL[j.status]
    byId('live-task').textContent = j.routine ? `Routine ${j.routine}: ${j.task}` : j.task
    byId('live-steps').replaceChildren(...Array.from(stepList(j).children))
    byId('live-meta').textContent = meta(j)
  }

  const list = byId('history')
  list.replaceChildren(
    ...s.history.map((j) => {
      const li = el('li')
      const d = el('details')
      const sum = el('summary')
      sum.append(
        el('span', 'sum-task', j.routine ? `Routine ${j.routine}: ${j.task}` : j.task),
        el('span', `badge ${j.status}`, LABEL[j.status]),
        el('span', 'muted small', new Date(j.startedAt).toLocaleString())
      )
      d.append(sum)
      if (j.reason) d.append(el('p', 'muted small', j.reason))
      d.append(stepList(j), el('p', 'muted small', meta(j)))
      li.append(d)
      return li
    })
  )
  byId('empty').hidden = s.history.length > 0
  byId('clear').toggleAttribute('disabled', s.history.length === 0)
  byId('foot').textContent = s.backend ? `Input: ${s.backend}` : ''
}

form.addEventListener('submit', async (e) => {
  e.preventDefault()
  const text = task.value.trim()
  if (!text) return
  start.disabled = true
  const err = await window.openrobinJobs.start(text)
  if (err) {
    blocked.hidden = false
    blocked.textContent = err
  } else task.value = ''
})
byId('stop').addEventListener('click', () => window.openrobinJobs.stop())
byId('clear').addEventListener('click', () => void window.openrobinJobs.clearHistory())
window.openrobinJobs.onUpdate(render)
void window.openrobinJobs.get().then(render)
