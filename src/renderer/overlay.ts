const buddy = document.getElementById('buddy') as HTMLDivElement
const label = document.getElementById('label') as HTMLDivElement
const hud = document.getElementById('hud') as HTMLPreElement

/** Move the buddy so its anchor (the cursor tip) is at (x, y) in overlay-local px. */
function moveBuddy(x: number, y: number): void {
  buddy.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`
}

window.openrobin.onBuddyMove((m) => {
  moveBuddy(m.x, m.y)
  label.textContent = m.source === 'fixed-corner' ? 'fixed corner (cursor unknown)' : ''
})

window.openrobin.onPttState((s) => {
  buddy.classList.toggle('listening', s.down)
})

window.openrobin.onStatus((lines) => {
  hud.textContent = Object.entries(lines)
    .map(([k, v]) => `${k}: ${v}`)
    .join('\n')
})

// Dev screenshots (?demo=1 is not used; main sets this via the status line instead).
window.openrobin.onStatus((lines) => {
  document.body.classList.toggle('demo', lines['session'] === 'demo')
})
