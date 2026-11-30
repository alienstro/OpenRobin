// Dev tool: a plain window that logs the mouse clicks it receives. Used to check that the
// OpenRobin overlay (always on top) is truly click-through, also over a fullscreen window.
//   node_modules/electron/dist/electron scripts/click-probe.mjs [--fullscreen]
import { app, BrowserWindow } from 'electron'

app.whenReady().then(() => {
  const win = new BrowserWindow({
    fullscreen: process.argv.includes('--fullscreen'),
    width: 900,
    height: 600,
    title: 'click probe',
    webPreferences: { contextIsolation: true }
  })
  const page = `<body style="margin:0;background:#2a6f4f;color:#fff;font:24px sans-serif">
    <p style="padding:20px">click probe</p>
    <script>addEventListener('mousedown', e => console.log('PROBE_CLICK ' + e.clientX + ',' + e.clientY))</script>`
  win.webContents.on('console-message', (e) => {
    const m = e.message ?? ''
    if (m.startsWith('PROBE_CLICK')) console.log(m)
  })
  void win.loadURL('data:text/html,' + encodeURIComponent(page))
})
