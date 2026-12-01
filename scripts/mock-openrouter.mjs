#!/usr/bin/env node
// Local stand-in for the OpenRouter API so the whole voice loop can be exercised with no key
// and no credits. Dev tool only:
//
//   node scripts/mock-openrouter.mjs            # listens on 127.0.0.1:8787
//   OPENROBIN_OPENROUTER_URL=http://127.0.0.1:8787/api/v1 OPENROUTER_API_KEY=mock npm run dev
//
// MOCK_POINT_FRAC="0.75,0.3"  where the fake model points, as a fraction of the screenshot
//                            (the reply streams as SSE and splits a tag across chunks on purpose)
// MOCK_STEP_FRAC="0.5,0.5"  every walkthrough step points there (default: a new spot for each step)
// MOCK_STATUS=402            make /chat/completions fail with that HTTP status
// MOCK_AGENT_SCRIPT=<file>   JSON list of actions for agent jobs, one for each step. A click has
//                            "fx" and "fy" (a fraction of the screenshot) in place of x and y.
// MOCK_AGENT_DELAY_MS=5000   wait before each agent reply (to test a stop while the model thinks)
// MOCK_SAVE_TEXT=<file>      append the text of every agent request (to check what the model never sees)
// MOCK_SAVE_DIR=/some/dir    save every screenshot the app sends (to check what the model sees)
import { createServer } from 'node:http'
import { setTimeout } from 'node:timers'
import { execFileSync } from 'node:child_process'
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const port = Number(process.env.MOCK_PORT ?? 8787)
const frac = (process.env.MOCK_POINT_FRAC ?? '0.75,0.3').split(',').map(Number)
const saveDir = process.env.MOCK_SAVE_DIR
if (saveDir) mkdirSync(saveDir, { recursive: true })

// A short two-tone beep stands in for synthesized speech.
const dir = mkdtempSync(join(tmpdir(), 'openrobin-mock-'))
const mp3 = join(dir, 'beep.mp3')
execFileSync('ffmpeg', [
  '-loglevel',
  'error',
  '-f',
  'lavfi',
  '-i',
  'sine=frequency=660:duration=2.5',
  '-q:a',
  '6',
  mp3
])
const beep = readFileSync(mp3)

const readBody = (req) =>
  new Promise((resolve) => {
    const chunks = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => resolve(Buffer.concat(chunks)))
  })

createServer(async (req, res) => {
  const path = new URL(req.url, 'http://x').pathname.replace(/^\/api\/v1/, '')
  const auth = req.headers.authorization
  const body = req.method === 'POST' ? await readBody(req) : null
  console.log(
    req.method,
    path,
    auth ? `auth(${auth.length})` : 'no-auth',
    body ? `${body.length}B` : ''
  )
  const json = (status, obj) => {
    res.writeHead(status, { 'content-type': 'application/json' })
    res.end(JSON.stringify(obj))
  }
  if (!auth || auth === 'Bearer bad')
    return json(401, { error: { code: 401, message: 'User not found.' } })
  if (path === '/key')
    return json(200, { data: { label: 'mock', usage: 0.12, limit: 5, limit_remaining: 4.88 } })
  if (path === '/audio/transcriptions') {
    const wav = Buffer.from(JSON.parse(body).input_audio.data, 'base64')
    if (saveDir) writeFileSync(join(saveDir, `mic-${Date.now()}.wav`), wav)
    return json(200, { text: 'Where is the thing I should click?' })
  }
  if (path === '/audio/speech') {
    res.writeHead(200, { 'content-type': 'audio/mpeg' })
    return res.end(beep)
  }
  if (path === '/chat/completions') {
    if (process.env.MOCK_STATUS) {
      const s = Number(process.env.MOCK_STATUS)
      return json(s, { error: { code: s, message: 'mock failure' } })
    }
    const req_ = JSON.parse(body)
    const last = req_.messages.at(-1).content
    const system = String(req_.messages[0]?.content ?? '')
    const reply_ = (text) => {
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`)
      res.write('data: [DONE]\n\n')
      res.end()
    }
    // A request to write a memory note: text only.
    if (typeof last === 'string' && system.includes('long-term memory')) {
      console.log('  summary request', last.length, 'chars')
      return reply_('The user asked how to export a PDF and was guided step by step.')
    }
    // Morning suggestions: a JSON array of short texts, and an injected line in the notes is ignored.
    if (system.includes('You suggest what the user could do next')) {
      console.log('  morning suggestions request')
      const answer = {
        choices: [
          {
            message: {
              content: JSON.stringify([
                'Summarize what is on my screen',
                'What does this terminal show?',
                'Help me tidy this window'
              ])
            }
          }
        ],
        usage: { prompt_tokens: 1500, completion_tokens: 40, total_tokens: 1540, cost: 0.004 }
      }
      return json(200, answer)
    }
    // An agent job: the reply is one JSON action, not a stream. The usage field is real-looking.
    if (system.includes('control the mouse and the keyboard')) {
      const all = last
        .filter((p) => p.type === 'text')
        .map((p) => p.text)
        .join('\n')
      const [, w, h] = /(\d+)x(\d+) pixels/.exec(all) ?? [0, 1280, 800]
      const n = Number(/step (\d+) of at most/.exec(all)?.[1] ?? 1)
      const script = process.env.MOCK_AGENT_SCRIPT
        ? JSON.parse(readFileSync(process.env.MOCK_AGENT_SCRIPT, 'utf8'))
        : []
      const act = { ...(script[n - 1] ?? { type: 'done', summary: 'The mock job is finished.' }) }
      if (act.fx !== undefined) {
        act.x = Math.round(act.fx * Number(w))
        act.y = Math.round(act.fy * Number(h))
        delete act.fx
        delete act.fy
      }
      // MOCK_SAVE_TEXT=<file>: keep the text that the model got, to check what it never sees.
      if (process.env.MOCK_SAVE_TEXT) appendFileSync(process.env.MOCK_SAVE_TEXT, `${all}\n=====\n`)
      console.log('  agent step', n, act.type)
      const answer = {
        choices: [{ message: { content: JSON.stringify({ thought: `Step ${n}.`, action: act }) } }],
        usage: { prompt_tokens: 1500, completion_tokens: 40, total_tokens: 1540, cost: 0.004 }
      }
      const delay = Number(process.env.MOCK_AGENT_DELAY_MS ?? 0)
      return delay ? void setTimeout(() => json(200, answer), delay) : json(200, answer)
    }
    const text = last.find((p) => p.type === 'text').text
    const [, w, h] = /(\d+)x(\d+) pixels/.exec(text)
    const img = last.find((p) => p.type === 'image_url').image_url.url
    if (saveDir)
      writeFileSync(join(saveDir, `shot-${w}x${h}.jpg`), Buffer.from(img.split(',')[1], 'base64'))
    // A walkthrough step: one sentence and one marker for the step that is asked.
    const stepAsk = /step (\d+) of (\d+)/.exec(text)
    if (system.includes('one step at a time') && stepAsk) {
      const n = Number(stepAsk[1])
      const total = Number(stepAsk[2])
      const fixed = process.env.MOCK_STEP_FRAC?.split(',').map(Number)
      const sx = Math.round((fixed ? fixed[0] : 0.25 + 0.1 * n) * Number(w))
      const sy = Math.round((fixed ? fixed[1] : 0.2 + 0.08 * n) * Number(h))
      console.log('  walkthrough step', n, 'of', total)
      const closing = n >= total ? ' [FINISH:done]' : ''
      return reply_(`This is step ${n}, click here [POINT:${sx},${sy}:Step ${n}].${closing}`)
    }
    const said = String(text.split('The user said:')[1] ?? '')
    if (/how do i/i.test(said)) {
      return reply_(
        "Let's do it together, step by step. [WALKTHROUGH:Export a PDF|Open the menu|Pick export|Save the file]"
      )
    }
    if (/shorter|remember/i.test(said)) {
      return reply_('Okay, I will keep my answers short. [REMEMBER:answer length: short]')
    }
    if (process.env.MOCK_LOG_PROMPT) console.log('  system prompt tail:', system.slice(-400))
    const px = Math.round(frac[0] * Number(w))
    const py = Math.round(frac[1] * Number(h))
    // The reply streams in small pieces. One tag is cut in two, as a real stream can do.
    const reply =
      `It is right over there [POINT:${px},${py}:This one]. ` +
      `The box around it shows the whole area [BOX:${px - 80},${py - 40},160,80:The area]. ` +
      `[SUGGEST:What does this do?][SUGGEST:Where else can I find it?]`
    console.log(
      '  chat model',
      req_.model,
      'image',
      `${w}x${h}`,
      'point',
      [px, py],
      'stream',
      req_.stream
    )
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    const pieces = reply.match(/.{1,17}/gs)
    let i = 0
    const next = () => {
      if (i >= pieces.length) {
        res.write('data: [DONE]\n\n')
        return res.end()
      }
      const chunk = { choices: [{ delta: { content: pieces[i++] } }] }
      res.write(`data: ${JSON.stringify(chunk)}\n\n`)
      setTimeout(next, 60)
    }
    return next()
  }
  json(404, { error: { code: 404, message: `mock: no route ${path}` } })
}).listen(port, '127.0.0.1', () =>
  console.log(`mock openrouter on http://127.0.0.1:${port}/api/v1`)
)
