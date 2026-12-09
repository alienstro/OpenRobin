import { jobTitle, type JobRecord } from '../shared/agent-job'
import type { JobsSnapshot } from '../shared/ipc'
import { outcomeLabel, statusLabel, stepMark } from '../shared/job-labels'
import { applyI18n, t, tn, getLocale } from './i18n'
import { fillQuestion } from './question'

applyI18n()

const byId = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T
const form = byId<HTMLFormElement>('new')
const task = byId<HTMLTextAreaElement>('task')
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

// Hand-drawn strokes of the step marks (issue 31).
const MARKS = {
  check: 'M4 10.5c1.7 1.3 3 2.9 4.1 4.9C10.2 10.4 13 6.4 16.5 3.8',
  cross: 'M5.5 5.5c3 2.8 6 6 9 9M14.5 5.5c-3 2.9-6 6-9 9'
}
const SVG = 'http://www.w3.org/2000/svg'

function markSvg(kind: keyof typeof MARKS): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg')
  svg.setAttribute('class', `mark ${kind}`)
  svg.setAttribute('viewBox', '0 0 20 20')
  svg.setAttribute('aria-hidden', 'true')
  const path = document.createElementNS(SVG, 'path')
  path.setAttribute('d', MARKS[kind])
  svg.append(path)
  return svg
}

function stepList(job: JobRecord): HTMLOListElement {
  const ol = el('ol', 'steps')
  for (const s of job.steps) {
    const li = el('li', 'step')
    const text = el('div', 'step-text')
    text.append(
      el('span', 'step-action', `${s.n}. ${s.action} `),
      el('span', `out-${s.outcome}`, `(${outcomeLabel(s.outcome)})`)
    )
    if (s.thought) text.append(el('div', 'step-note', s.thought))
    if (s.note) text.append(el('div', 'step-note', s.note))
    li.append(markSvg(stepMark(s.outcome)), text)
    ol.append(li)
  }
  return ol
}

const meta = (j: JobRecord): string => {
  const cost =
    j.costUsd !== null
      ? t('jobs.cost', { cost: j.costUsd.toFixed(3) })
      : j.tokens > 0
        ? t('jobs.costUnknown')
        : ''
  return t('jobs.meta', {
    steps: tn('jobs.steps', j.steps.length),
    tokens: j.tokens.toLocaleString(getLocale().code),
    cost
  })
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
    const status = statusLabel(j.status)
    byId('live-status').textContent = s.hint
      ? t('jobs.liveStatus', { status, hint: s.hint })
      : status
    byId('live-task').textContent = jobTitle(j)
    byId('live-steps').replaceChildren(...Array.from(stepList(j).children))
    byId('live-meta').textContent = meta(j)
  }
  byId('live-wait').hidden = !s.approve
  if (s.approve) {
    fillQuestion(byId('perm-q'), s.approve.action)
    byId('perm-job').hidden = !s.approve.canJob
    byId('perm-buttons').hidden = s.approve.keys
    byId('perm-panel').hidden = !s.approve.keys
  }

  const list = byId('history')
  list.replaceChildren(
    ...s.history.map((j) => {
      const li = el('li')
      const d = el('details')
      const sum = el('summary')
      const line = el('span', 'sum-line')
      line.append(el('span', `st-${j.status}`, statusLabel(j.status)))
      if (j.reason) line.append(' ', el('span', 'muted', j.reason))
      sum.append(
        el('span', 'sum-task', jobTitle(j)),
        line,
        el('span', 'muted small', new Date(j.startedAt).toLocaleString(getLocale().code))
      )
      d.append(sum, stepList(j), el('p', 'muted small', meta(j)))
      li.append(d)
      return li
    })
  )
  byId('empty').hidden = s.history.length > 0
  byId('clear').toggleAttribute('disabled', s.history.length === 0)
  byId('foot').textContent = s.backend ? t('jobs.input', { backend: s.backend }) : ''
}

// Enter starts the job, as the one-line box did. Shift+Enter adds a line.
task.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !start.disabled) {
    e.preventDefault()
    form.requestSubmit()
  }
})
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
for (const [id, action] of [
  ['perm-once', 'once'],
  ['perm-job', 'job'],
  ['perm-deny', 'deny']
] as const) {
  byId(id).addEventListener('click', () => window.openrobinJobs.answer(action))
}
byId('clear').addEventListener('click', () => void window.openrobinJobs.clearHistory())
window.openrobinJobs.onUpdate(render)
void window.openrobinJobs.get().then(render)
