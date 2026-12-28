import { expect, test } from 'vitest'
import { OpenRouterClient } from '../src/main/openrouter'
import {
  resolveWake,
  WakeCapture,
  wakeCommand,
  createDetector,
  speechDetector
} from '../src/main/wake'
import { normalizeSettings } from '../src/shared/settings'

const frame = (level = 0) => new Float32Array(1024).fill(level)

test('wake detection defaults on and respects a saved opt-out', () => {
  expect(normalizeSettings({}).wakeWord).toBe(true)
  expect(normalizeSettings({ wakeWord: false }).wakeWord).toBe(false)
})

test('the bundled model ignores silence', () => {
  const detect = createDetector('wake-model')
  for (let i = 0; i < 32; i++) expect(detect(frame())).toBe(false)
})

test('Robin alone cancels without a request', () => {
  const c = new WakeCapture((data) => !!data?.[0])
  for (let i = 0; i < 10; i++) c.feed(frame(0.05), i === 9)
  let result
  for (let i = 0; i < 100 && !result; i++) result = c.feed(frame(), false)
  expect(result).toBe('cancel')
})

test('a continuous question retains speech before the chime and ends after a pause', () => {
  const c = new WakeCapture((data) => !!data?.[0])
  for (let i = 0; i < 10; i++) c.feed(frame(0.05), i === 9)
  for (let i = 0; i < 8; i++) expect(c.feed(frame(0.03), false)).toBeUndefined()
  let result
  for (let i = 0; i < 32 && !result; i++) result = c.feed(frame(), false)
  expect(result).toMatchObject({ ok: true, durationMs: expect.any(Number) })
  if (typeof result === 'object' && result.ok) expect(result.durationMs).toBeGreaterThan(2000)
})

test('require the spoken prefix before a job or question', () => {
  expect(wakeCommand('Robin, open Google for me.')).toEqual({
    task: true,
    text: 'open Google for me.'
  })
  expect(wakeCommand('Robin what is this?')).toEqual({ task: false, text: 'what is this?' })
  expect(wakeCommand('Robin!')).toBeNull()
  expect(wakeCommand('open Google')).toBeNull()
  expect(wakeCommand('Robinson, open Google')).toBeNull()
})

test('a short chime echo does not submit a question', () => {
  const c = new WakeCapture((data) => !!data?.[0])
  c.feed(frame(0.05), true)
  for (let i = 0; i < 3; i++) c.feed(frame(0.04), false)
  let result
  for (let i = 0; i < 100 && !result; i++) result = c.feed(frame(), false)
  expect(result).toBe('cancel')
})

test('Fish speaker labels do not hide Robin or the command after a pause', async () => {
  const parse = async (text: string) => {
    const client = new OpenRouterClient({
      getKey: () => 'test',
      fetch: async () => Response.json({ text })
    })
    return wakeCommand(await client.transcribe('test', new Uint8Array()))
  }
  for (const transcript of [
    '<|speaker:0|> Robin opened my Facebook.',
    '<|speaker:0|> Robin. <|speaker:1|> Open my Facebook.'
  ]) {
    const request = await parse(transcript)
    expect(request?.task).toBe(true)
    expect(request?.text.toLowerCase()).toBe('open my facebook.')
  }
  expect(await parse('<|speaker:0|> Robin, what is this?')).toEqual({
    task: false,
    text: 'what is this?'
  })
  expect(await parse('<|speaker:0|> open my Facebook')).toBeNull()
  expect(await parse('I said <|speaker:0|> Robin, open Facebook')).toBeNull()
  expect(wakeCommand('Robin opened my Facebook yesterday.')?.task).toBe(false)
})

test('a quiet sentence after a loud wake word stays open across a 1.3 second pause', () => {
  const c = new WakeCapture((data) => !!data?.[0])
  c.feed(frame(0.8), true)
  for (let i = 0; i < 8; i++) c.feed(frame(0.003), false)
  for (let i = 0; i < 21; i++) expect(c.feed(frame(), false)).toBeUndefined()
  for (let i = 0; i < 8; i++) c.feed(frame(0.003), false)
  let result
  for (let i = 0; i < 36 && !result; i++) result = c.feed(frame(), false)
  expect(result).toMatchObject({ ok: true })
})

test('a 1.3 second pause does not cut off the end of a sentence', () => {
  const c = new WakeCapture((data) => !!data?.[0])
  c.feed(frame(0.1), true)
  for (let i = 0; i < 8; i++) c.feed(frame(0.05), false)
  for (let i = 0; i < 21; i++) expect(c.feed(frame(), false)).toBeUndefined()
})

test('a quoted request still requires a complete Robin prefix', () => {
  for (const heard of [
    '[imitate Robin\'s voice] "Robin, can you tell me what time it is?"',
    '“Hey, Robin! Can you tell me what time it is?”',
    'Robyn, can you tell me what time it is?'
  ])
    expect(wakeCommand(heard)?.text.toLowerCase()).toBe('can you tell me what time it is?')
  expect(wakeCommand('“Open Facebook”')).toBeNull()
  expect(wakeCommand('[Robin] open Facebook')).toBeNull()
  expect(wakeCommand('She said “Robin, open Facebook”')).toBeNull()
  expect(wakeCommand('Robin’s account')).toBeNull()
})

test('the local speech detector ignores a chime over steady noise', () => {
  const c = new WakeCapture(speechDetector('wake-model'))
  c.feed(frame(0.3), true)
  let result
  for (let i = 0; i < 100 && !result; i++) {
    const samples = Float32Array.from({ length: 1024 }, (_, j) => {
      const t = (1024 * i + j) / 16000
      return (
        0.008 * Math.sin(2 * Math.PI * 120 * t) +
        0.07 * Math.sin(2 * Math.PI * 880 * t) * Math.exp(-70 * t)
      )
    })
    result = c.feed(samples, false)
  }
  expect(result).toBe('cancel')
})

test('punctuation after Robin cannot start a request', () => {
  expect(wakeCommand('Robin...')).toBeNull()
  expect(wakeCommand('Robin, ...')).toBeNull()
})

test('a missing name requires a second wake and explicit confirmation', () => {
  const review = resolveWake('Open my Facebook.')
  expect(review).toEqual({ review: 'Open my Facebook.' })
  const pending = { text: 'Open my Facebook.', expires: 20000 }
  expect(resolveWake('Robin, confirm.', pending, 19000)).toEqual({
    text: pending.text,
    task: true
  })
  expect(resolveWake('confirm', pending, 19000)).toBeNull()
  expect(resolveWake('Robin, cancel!', pending, 19000)).toEqual({ cancelled: true })
  expect(resolveWake('Robin, confirm', pending, 20000)).toBeNull()
  expect(resolveWake('Robin, confirm')).toBeNull()
  expect(resolveWake('Robin, what time is it?', pending, 19000)).toEqual({
    text: 'what time is it?',
    task: false
  })
})

test('only a readable request can show a voice confirmation', () => {
  for (const input of [
    '',
    'Robin...',
    '“Hey Robin!”',
    '[music]',
    '...',
    'x'.repeat(161),
    'Open\u202e Google'
  ])
    expect(resolveWake(input)).toBeNull()
  expect(resolveWake('What is on my screen?')).toEqual({ review: 'What is on my screen?' })
})

test('a polite website request uses the same direct command', () => {
  expect(wakeCommand('Robin, can you please open my Facebook for me?')).toEqual({
    task: true,
    text: 'open my Facebook for me?'
  })
})

test('a Fish tone label can precede an unquoted wake word', () => {
  expect(wakeCommand('[calm] Robin, can you please open my Facebook?')).toEqual({
    text: 'open my Facebook?',
    task: true
  })
  expect(wakeCommand('[softly] Robin, what time is it?')?.text).toBe('what time is it?')
  expect(wakeCommand('[calm] Open Google')).toBeNull()
  expect(resolveWake('Robinson is here')).toBeNull()
  expect(resolveWake('I said Robin, open Facebook')).toBeNull()
})

test('a stop request cannot become a new question', () => {
  expect(resolveWake('Robin, stop.')).toEqual({ cancelled: true })
  expect(resolveWake('stop')).toBeNull()
})

test('the chime cannot change a command into a question', () => {
  expect(resolveWake('Robin. [beep] Open my Facebook.')).toEqual({
    text: 'Open my Facebook.',
    task: true
  })
  expect(resolveWake('Robin. [beep sound] What is 2 plus 2?')).toEqual({
    text: 'What is 2 plus 2?',
    task: false
  })
  expect(resolveWake('Robin. [beep] Open my Facebook and find me a cheapest iPhone 16e.')).toEqual({
    text: 'Open my Facebook and find me a cheapest iPhone 16e.',
    task: true
  })
  expect(resolveWake('Robin [chime]')).toBeNull()
  expect(resolveWake('Robin, type [beep] here.')).toEqual({ text: 'type [beep] here.', task: true })
})

test('a chime without the name allows review only', () => {
  expect(resolveWake('[beep] Open my Facebook.')).toEqual({ review: 'Open my Facebook.' })
  expect(resolveWake('[chime] Confirm.')).toBeNull()
  expect(resolveWake('[beep sound]')).toBeNull()
  expect(resolveWake('[Robin] open Facebook')).toBeNull()
  expect(resolveWake('She said Robin [beep] open Google')).toBeNull()
})
