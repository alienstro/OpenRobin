// The popup: the pairing step. The user types the code that OpenRobin shows in Settings.
const api = globalThis.browser ?? globalThis.chrome
const $ = (id) => document.getElementById(id)
const say = (text, bad) => {
  $('msg').textContent = text
  $('msg').className = bad ? 'bad' : ''
}

async function refresh() {
  const s = await api.runtime.sendMessage({ t: 'status' })
  $('state').textContent = s.paired
    ? s.status === 'connected'
      ? 'Paired and connected to OpenRobin.'
      : 'Paired. OpenRobin is not running or the link is not set up.'
    : 'Not paired.'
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
  if (!ok) say('Without this right, OpenRobin cannot use pages.', true)
  void refresh()
})

$('go').addEventListener('click', async () => {
  const code = $('code').value.trim()
  if (!/^\d{6}$/.test(code)) return say('Type the 6 digits.', true)
  say('Pairing…')
  const r = await api.runtime.sendMessage({ t: 'pair', code })
  say(r.ok ? 'Paired.' : r.error || 'Pairing failed.', !r.ok)
  void refresh()
})

$('unpair').addEventListener('click', async () => {
  await api.runtime.sendMessage({ t: 'unpair' })
  say('Unpaired. Also press Unpair in OpenRobin Settings.')
  void refresh()
})

void refresh()
