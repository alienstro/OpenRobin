import type { PanelInit } from '../shared/ipc'
import { applyI18n, t } from './i18n'
import { fillQuestion } from './question'

applyI18n()

const ask = document.getElementById('ask') as HTMLFormElement
const text = document.getElementById('text') as HTMLInputElement
const pills = document.getElementById('pills') as HTMLDivElement
const pillList = document.getElementById('pill-list') as HTMLDivElement
const pillsOff = document.getElementById('pills-off') as HTMLButtonElement
const send = ask.querySelector('button') as HTMLButtonElement

function showAsk(): void {
  ask.hidden = false
  send.disabled = true
  text.addEventListener('input', () => (send.disabled = !text.value.trim()))
  ask.addEventListener('submit', (e) => {
    e.preventDefault()
    if (text.value.trim()) window.openrobinPanel.ask(text.value)
  })
  text.focus()
}

function fillPills(into: HTMLElement, list: string[]): void {
  for (const q of list) {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'pill'
    b.textContent = q
    b.title = q
    b.addEventListener('click', () => window.openrobinPanel.ask(q))
    into.append(b)
  }
}

function showPills(list: string[], followUp: boolean): void {
  pills.hidden = false
  pillsOff.hidden = !followUp
  fillPills(pillList, list)
}
// The pills never get the keyboard focus, so Escape cannot close them: these buttons do (issue 51).
;(document.getElementById('pills-close') as HTMLButtonElement).addEventListener('click', () =>
  window.openrobinPanel.close()
)
pillsOff.addEventListener('click', () => window.openrobinPanel.hideSuggestions())

const walk = document.getElementById('walk') as HTMLElement
const walkNext = document.getElementById('walk-next') as HTMLButtonElement

function showWalk(c: NonNullable<PanelInit['walk']>): void {
  walk.hidden = false
  const text = (id: string, v: string): void => {
    ;(document.getElementById(id) as HTMLElement).textContent = v
  }
  text('walk-title', c.title)
  text('walk-count', t('panel.step', { step: c.step, total: c.total }))
  text('walk-caption', c.caption)
  ;(document.getElementById('walk-bar') as HTMLElement).style.width =
    `${Math.round((c.step / c.total) * 100)}%`
  walkNext.disabled = c.busy
  walkNext.textContent = t(c.step >= c.total ? 'common.done' : 'common.next')
}
walkNext.addEventListener('click', () => window.openrobinPanel.walk('next'))
;(document.getElementById('walk-stop') as HTMLButtonElement).addEventListener('click', () =>
  window.openrobinPanel.walk('stop')
)

const agent = document.getElementById('agent') as HTMLElement
const byId = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T

function showAgent(c: NonNullable<PanelInit['agent']>): void {
  agent.hidden = false
  byId('agent-count').textContent = t('panel.step', { step: c.step, total: c.maxSteps })
  byId('agent-task').textContent = c.task
  byId('agent-line').textContent = c.line
  byId('agent-hint').textContent = c.hint
  confirmAlways(false)
  byId('agent-approve').hidden = !c.approve
  if (c.approve) fillQuestion(byId('agent-action'), c.approve.action)
}
for (const [id, action] of [
  ['agent-stop', 'stop'],
  ['agent-once', 'once'],
  ['agent-job', 'job'],
  ['agent-deny', 'deny']
] as const) {
  byId(id).addEventListener('click', () => window.openrobinPanel.agent(action))
}

/** The warning takes the place of the question, so one click cannot turn it on (ADR 0030). */
function confirmAlways(on: boolean): void {
  byId('agent-approve').hidden = on
  byId('agent-always-confirm').hidden = !on
}
byId('agent-always').addEventListener('click', () => confirmAlways(true))
byId('always-back').addEventListener('click', () => confirmAlways(false))
byId('always-on').addEventListener('click', () => window.openrobinPanel.agent('always'))

function showResult(text: string, next: string[]): void {
  byId('result').hidden = false
  byId('result-text').textContent = text
  fillPills(byId('result-pills'), next)
}
byId('result-close').addEventListener('click', () => window.openrobinPanel.close())
byId('result-ask').addEventListener('click', () => window.openrobinPanel.followUp())

window.openrobinPanel.onInit((i: PanelInit) => {
  if (i.mode === 'ask') showAsk()
  else if (i.mode === 'agent' && i.agent) showAgent(i.agent)
  else if (i.mode === 'walk' && i.walk) showWalk(i.walk)
  else if (i.mode === 'result' && i.result) showResult(i.result, i.suggestions)
  else showPills(i.suggestions, !!i.followUp)
})

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') window.openrobinPanel.close()
})
// A click outside the text box moves the focus away: the box has done its job.
window.addEventListener('blur', () => {
  if (!ask.hidden) window.setTimeout(() => window.openrobinPanel.close(), 150)
})
