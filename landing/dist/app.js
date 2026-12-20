/* global document */
const examples = [
  ['How do I brighten this photo?', 'Drag <b>Exposure</b> to the right to brighten your photo.'],
  [
    'How can I make the mountains stand out?',
    'Raise <b>Contrast</b> to separate the shadows from the highlights.'
  ],
  [
    'How do I make the lake more colorful?',
    'Move <b>Saturation</b> to the right to bring out the blue and green.'
  ]
]
const controls = document.querySelector('#controls')
const sliders = [...controls.querySelectorAll('input')]
function adjust() {
  const [e, c, s, w, h] = sliders.map((el) => Number(el.value))
  sliders.forEach((el) => (el.previousElementSibling.value = el.value))
  document.querySelector('.photo img').style.filter =
    `brightness(${1 + e / 100}) contrast(${1 + c / 100}) saturate(${1 + s / 50}) sepia(${Math.abs(w) / 100}) hue-rotate(${w < 0 ? 180 : 0}deg) brightness(${1 + h / 250})`
}
controls.addEventListener('input', adjust)
const choices = [...document.querySelectorAll('.switch button')]
function select(i) {
  choices.forEach((b, n) => b.setAttribute('aria-pressed', n === i))
  sliders.forEach((el, n) => el.parentNode.classList.toggle('active', n === i))
  document.querySelector('#prompt').textContent = examples[i][0]
  document.querySelector('#answer').innerHTML = examples[i][1]
  document.querySelector('.guide').style.setProperty('--offset', i * 74 + 'px')
}
choices.forEach((b, i) => (b.onclick = () => select(i)))
select(0)
const builds = [
  ['macOS · Apple silicon', 'arm64.dmg'],
  ['macOS · Intel', 'x64.dmg'],
  ['Linux · x86_64', 'x86_64.AppImage'],
  ['Linux · ARM64', 'arm64.AppImage']
]
document.querySelector('#builds').innerHTML = builds
  .map(
    ([name, file]) =>
      `<a href="https://github.com/alienstro/OpenRobin/releases/download/v0.1.3/OpenRobin-0.1.3-${file}">${name}<svg><use href="#down"/></svg></a>`
  )
  .join('')
const video = document.querySelector('video')
document.querySelectorAll('[data-dialog]').forEach(
  (b) =>
    (b.onclick = () => {
      const d = document.getElementById(b.dataset.dialog)
      d.showModal()
      if (d.id === 'demo') video.play().catch(() => {})
    })
)
document.querySelectorAll('dialog').forEach((d) => {
  d.querySelector('.close').onclick = () => d.close()
  d.onclose = () => video.pause()
  d.onclick = (e) => {
    if (e.target === d && !d.matches(':hover')) d.close()
  }
})
