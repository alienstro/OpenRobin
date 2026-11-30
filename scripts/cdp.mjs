#!/usr/bin/env node
/* global fetch, WebSocket */
// Dev tool: run JavaScript in a window of the app and save a screenshot, through the Chromium
// debug port (scripts/nested-kwin.sh starts the app with port 9333).
//
//   node scripts/cdp.mjs <part of the page URL> <js | -> [out.png]
//   node scripts/cdp.mjs onboarding.html "document.getElementById('next').click()" step.png
import { writeFileSync } from 'node:fs'

const [part, js, out] = process.argv.slice(2)
const port = process.env.CDP_PORT ?? 9333
const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json()
const target = targets.find((t) => t.url.includes(part ?? ''))
if (!target) {
  console.error(
    'no page matches',
    part,
    targets.map((t) => t.url)
  )
  process.exit(1)
}
const ws = new WebSocket(target.webSocketDebuggerUrl)
ws.onclose = () => process.exit(0)
await new Promise((resolve) => (ws.onopen = resolve))
let id = 0
const waiting = new Map()
ws.onmessage = (m) => {
  const d = JSON.parse(m.data)
  waiting.get(d.id)?.(d)
}
const send = (method, params = {}) =>
  new Promise((resolve) => {
    waiting.set(++id, resolve)
    ws.send(JSON.stringify({ id, method, params }))
  })
if (js && js !== '-') {
  const r = await send('Runtime.evaluate', {
    expression: js,
    awaitPromise: true,
    returnByValue: true
  })
  console.log(
    JSON.stringify(r.result?.result?.value ?? r.result?.exceptionDetails?.text ?? r.error)
  )
}
if (out) {
  const r = await send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(out, Buffer.from(r.result.data, 'base64'))
  console.log('saved', out)
}
ws.close()
process.exit(0)
