// The popup: the pairing step. The user types the code that OpenRobin shows in Settings.
const api = globalThis.browser ?? globalThis.chrome
const $ = (id) => document.getElementById(id)
/** The text of a message of _locales. The browser picks the language of the browser. */
const t = (key) => api.i18n.getMessage(key) || key

/** Put a text with <b> tags into an element. Any other tag stays plain text. */
function setBold(el, text) {
  el.replaceChildren()
  text.split(/(<b>.*?<\/b>)/).forEach((part) => {
    const m = /^<b>(.*)<\/b>$/.exec(part)
    if (m) {
      const b = document.createElement('b')
      b.textContent = m[1]
      el.append(b)
    } else if (part) el.append(document.createTextNode(part))
  })
}

for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n)
for (const el of document.querySelectorAll('[data-i18n-html]')) {
  setBold(el, t(el.dataset.i18nHtml))
}
for (const el of document.querySelectorAll('[data-i18n-aria-label]')) {
  el.setAttribute('aria-label', t(el.dataset.i18nAriaLabel))
}
document.documentElement.lang = api.i18n.getUILanguage()
const say = (text, bad) => {
  $('msg').textContent = text
  $('msg').className = bad ? 'bad' : ''
}

async function refresh() {
  const s = await api.runtime.sendMessage({ t: 'status' })
  $('state').textContent = s.paired
    ? s.status === 'connected'
      ? t('statePairedConnected')
      : t('statePairedOffline')
    : t('stateNotPaired')
  // Two steps: first the right to use pages, then the code. In Firefox the popup closes while the
  // browser asks, so the two steps must not depend on each other in one click.
  const allowed = await api.permissions.contains(HOSTS)
  $('allow').hidden = s.paired || allowed
  $('pair').hidden = s.paired || !allowed
  $('unpair').hidden = !s.paired
  if (s.error && s.status !== 'connected') say(s.error, true)
}

const HOSTS = { origins: ['http://*/*', 'https://*/*'] }

$('allow-btn').addEventListener('click', async () => {
  // The user gesture lets the browser ask once for the right to read and use pages.
  const ok = await api.permissions.request(HOSTS)
  if (!ok) say(t('needRight'), true)
  void refresh()
})

$('go').addEventListener('click', async () => {
  const code = $('code').value.trim()
  if (!/^\d{6}$/.test(code)) return say(t('typeDigits'), true)
  say(t('pairing'))
  const r = await api.runtime.sendMessage({ t: 'pair', code })
  say(r.ok ? t('paired') : r.error || t('pairFailed'), !r.ok)
  void refresh()
})

$('unpair').addEventListener('click', async () => {
  await api.runtime.sendMessage({ t: 'unpair' })
  say(t('unpaired'))
  void refresh()
})

void refresh()
