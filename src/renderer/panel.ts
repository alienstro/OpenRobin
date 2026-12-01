import type { PanelInit } from '../shared/ipc'

const ask = document.getElementById('ask') as HTMLFormElement
const text = document.getElementById('text') as HTMLInputElement
const pills = document.getElementById('pills') as HTMLDivElement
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

function showPills(list: string[]): void {
  pills.hidden = false
  for (const q of list) {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'pill'
    b.textContent = q
    b.title = q
    b.addEventListener('click', () => window.openrobinPanel.ask(q))
    pills.append(b)
  }
}

const walk = document.getElementById('walk') as HTMLElement
const walkNext = document.getElementById('walk-next') as HTMLButtonElement

function showWalk(c: NonNullable<PanelInit['walk']>): void {
  walk.hidden = false
  const text = (id: string, v: string): void => {
    ;(document.getElementById(id) as HTMLElement).textContent = v
  }
  text('walk-title', c.title)
  text('walk-count', `Step ${c.step} of ${c.total}`)
  text('walk-caption', c.caption)
  ;(document.getElementById('walk-bar') as HTMLElement).style.width =
    `${Math.round((c.step / c.total) * 100)}%`
  walkNext.disabled = c.busy
  walkNext.textContent = c.step >= c.total ? 'Done' : 'Next'
}
walkNext.addEventListener('click', () => window.openrobinPanel.walk('next'))
;(document.getElementById('walk-stop') as HTMLButtonElement).addEventListener('click', () =>
  window.openrobinPanel.walk('stop')
)

const agent = document.getElementById('agent') as HTMLElement
const byId = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T

function showAgent(c: NonNullable<PanelInit['agent']>): void {
  agent.hidden = false
  byId('agent-count').textContent = `Step ${c.step} of ${c.maxSteps}`
  byId('agent-task').textContent = c.task
  byId('agent-line').textContent = c.line
  byId('agent-hint').textContent = c.hint
  byId('agent-approve').hidden = !c.approve
  byId('agent-bar').hidden = !!c.approve
  if (c.approve) byId('agent-action').textContent = c.approve.action
  byId('agent-job').hidden = !c.approve?.canJob
}
for (const [id, action] of [
  ['agent-stop', 'stop'],
  ['agent-once', 'once'],
  ['agent-job', 'job'],
  ['agent-deny', 'deny']
] as const) {
  byId(id).addEventListener('click', () => window.openrobinPanel.agent(action))
}

window.openrobinPanel.onInit((i: PanelInit) => {
  if (i.mode === 'ask') showAsk()
  else if (i.mode === 'agent' && i.agent) showAgent(i.agent)
  else if (i.mode === 'walk' && i.walk) showWalk(i.walk)
  else showPills(i.suggestions)
})

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') window.openrobinPanel.close()
})
// A click outside the text box moves the focus away: the box has done its job.
window.addEventListener('blur', () => {
  if (!ask.hidden) window.setTimeout(() => window.openrobinPanel.close(), 150)
})
