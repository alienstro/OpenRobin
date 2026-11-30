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

window.openrobinPanel.onInit((i: PanelInit) => {
  if (i.mode === 'ask') showAsk()
  else showPills(i.suggestions)
})

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') window.openrobinPanel.close()
})
// A click outside the text box moves the focus away: the box has done its job.
window.addEventListener('blur', () => {
  if (!ask.hidden) window.setTimeout(() => window.openrobinPanel.close(), 150)
})
