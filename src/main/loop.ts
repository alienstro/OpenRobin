import { app } from 'electron'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { AppError, toAppError, userMessage } from '../shared/errors'
import { resolveTag, type ScreenInfo } from '../shared/annotations'
import { ReplyParser, type SpokenUnit } from '../shared/reply'
import type { AnnotationItem, BuddyState, MicResult } from '../shared/ipc'
import { captureForModel, type ModelShots } from './capture'
import { getLastPointer } from './cursor'
import { getApiKey } from './keystore'
import { log } from './log'
import { OpenRouterClient } from './openrouter'
import {
  getOverlay,
  onClipEvent,
  sendAnnotations,
  sendBubble,
  sendBuddyState,
  sendClip,
  sendMic,
  sendPoint,
  sendStopAudio,
  stopMic
} from './overlay'
import { closePanel, openAskBox, showPills } from './panel'
import { buildMessages, type Turn } from './prompt'
import { getSettings } from './settings-store'
import { SpeechSession } from './speech'

export const client = new OpenRouterClient({
  getKey: getApiKey,
  // Dev-only override (mock server); packaged builds always talk to openrouter.ai.
  baseUrl: app.isPackaged ? undefined : process.env['OPENROBIN_OPENROUTER_URL']
})

/** Taps shorter than this are accidents, not questions. */
const MIN_RECORDING_MS = 350
/** Below this peak level the mic delivered silence (muted / wrong device). */
const SILENCE_PEAK = 0.001
const HISTORY_TURNS = 3
/** A follow-up after this long starts a fresh conversation. */
const IDLE_RESET_MS = 10 * 60 * 1000
/** The robin stays at a POINT spot this long, after the last POINT. */
const POINT_HOLD_MS = 3500
/** A closed panel needs this long to leave the screen before the screenshot. */
const PANEL_GONE_MS = 150

let run: AbortController | null = null
let runId = 0
let speech: SpeechSession | null = null
/** True between key-down and key-up (the mic is open). */
let recording = false
let history: Turn[] = []
let lastTurnAt = 0
let nextAnnotation = 1
let openSettings: () => void = () => undefined
let setStatus: (k: string, v: string) => void = () => undefined
let onActivity: (label: string) => void = () => undefined

export function initLoop(deps: {
  openSettings: () => void
  setStatus: (k: string, v: string) => void
  /** Human-readable activity for the tray ("Ready", "Listening…", …). */
  onActivity: (label: string) => void
}): void {
  onActivity = deps.onActivity
  openSettings = deps.openSettings
  setStatus = deps.setStatus
  onClipEvent((e) => speech?.handle(e))
}

const ACTIVITY: Record<BuddyState, string> = {
  idle: 'Ready',
  listening: 'Listening…',
  thinking: 'Thinking…',
  speaking: 'Speaking…'
}
const state = (s: BuddyState): void => {
  sendBuddyState(s)
  onActivity(ACTIVITY[s])
}

/** Forget the conversation so far (tray "New conversation", or after IDLE_RESET_MS). */
export function newConversation(): void {
  history = []
  lastTurnAt = 0
  log('loop', 'new conversation')
}

/** Stop whatever the buddy is doing right now (tray "Stop"). */
export function stopAll(): void {
  cancelCurrent()
  state('idle')
}

/** Stop the voice, the drawings, the pills and the open question box. */
function cancelCurrent(): void {
  run?.abort()
  run = null
  speech = null
  sendStopAudio()
  sendPoint(null)
  sendAnnotations(null)
  sendBubble(null)
  closePanel()
  if (recording) sendMic({ cmd: 'cancel' })
  recording = false
}

function showError(e: unknown, stage?: Parameters<typeof toAppError>[1]): void {
  const err = toAppError(e, stage)
  log('loop', 'error', err.stage ?? '-', err.kind, err.status ?? '', err.message)
  setStatus('last', `${err.kind}${err.stage ? `/${err.stage}` : ''}: ${err.message}`.slice(0, 80))
  state('idle')
  sendBubble({ text: userMessage(err), kind: 'error', ttlMs: 9000 })
  if (err.kind === 'no-key' || err.kind === 'bad-key') openSettings()
}

/** The mic result; OPENROBIN_FAKE_MIC=<file.wav> substitutes a file (dev/tests, no microphone). */
async function recordingResult(): Promise<MicResult> {
  const real = await stopMic()
  const fake = process.env['OPENROBIN_FAKE_MIC']
  if (!fake) return real
  return { ok: true, wav: await readFile(fake), durationMs: 2000, peak: 0.5 }
}

/** Dev: OPENROBIN_SHOT_AFTER_ANSWER=<file.png> saves the overlay after the first drawing. */
function debugShotOverlay(delayMs = 1800): void {
  const file = process.env['OPENROBIN_SHOT_AFTER_ANSWER']
  const win = getOverlay()
  if (!file || !win) return
  setTimeout(() => {
    void win.webContents
      .capturePage()
      .then((img) => writeFile(file, img.toPNG()))
      .catch(() => undefined)
  }, delayMs)
}

const capture = (pointer = getLastPointer()): Promise<ModelShots> =>
  captureForModel(join(app.getPath('userData'), 'captures'), pointer).catch((e) => {
    throw new AppError('capture', (e as Error).message, 'capture')
  })

/** Hotkey pressed: start listening (and cancel whatever the buddy was still doing). */
export function pttDown(): void {
  cancelCurrent()
  if (!getApiKey()) {
    showError(new AppError('no-key', 'No API key', 'key'))
    return
  }
  recording = true
  sendMic({ cmd: 'start' })
  state('listening')
}

/** Hotkey released: transcribe + screenshot in parallel, ask the model, speak, point. */
export async function pttUp(): Promise<void> {
  if (!recording) return
  recording = false
  const ctl = new AbortController()
  run = ctl
  const { signal } = ctl
  const settings = getSettings()
  try {
    const rec = await recordingResult()
    if (signal.aborted) return
    if (!rec.ok) throw new AppError('mic', rec.error, 'mic')
    if (rec.durationMs < MIN_RECORDING_MS) {
      state('idle')
      return
    }
    log('loop', 'recorded', `${rec.durationMs}ms peak ${rec.peak.toFixed(4)}`)
    if (rec.peak < SILENCE_PEAK) {
      throw new AppError(
        'mic',
        "I couldn't hear anything. Is your microphone muted or the wrong one selected?",
        'mic'
      )
    }
    state('thinking')
    const t0 = Date.now()
    const [transcript, shots] = await Promise.all([
      client.transcribe(settings.sttModel, rec.wav, signal),
      capture()
    ])
    if (signal.aborted) return
    log('loop', 'heard', JSON.stringify(transcript), `${Date.now() - t0}ms`)
    if (!transcript) {
      state('idle')
      sendBubble({
        text: "I didn't catch that. Hold the key and try again.",
        kind: 'info',
        ttlMs: 4000
      })
      return
    }
    await answer(transcript, shots, ctl, t0)
  } catch (e) {
    if (signal.aborted) return
    showError(e)
  } finally {
    if (run === ctl) run = null
  }
}

/** Open the box for a typed question (double tap, shortcut or tray). It stops the voice first. */
export function openTyped(): void {
  cancelCurrent()
  state('idle')
  if (!getApiKey()) {
    showError(new AppError('no-key', 'No API key', 'key'))
    return
  }
  openAskBox()
}

/** The user typed a question (or clicked a pill): same loop, no microphone. */
export async function askText(text: string): Promise<void> {
  const question = text.trim()
  if (!question) return
  cancelCurrent()
  if (!getApiKey()) {
    showError(new AppError('no-key', 'No API key', 'key'))
    return
  }
  const ctl = new AbortController()
  run = ctl
  const { signal } = ctl
  try {
    state('thinking')
    const t0 = Date.now()
    // The question box must be gone from the screen before the screenshot.
    await new Promise((r) => setTimeout(r, PANEL_GONE_MS))
    if (signal.aborted) return
    const shots = await capture()
    if (signal.aborted) return
    log('loop', 'typed', JSON.stringify(question))
    await answer(question, shots, ctl, t0)
  } catch (e) {
    if (signal.aborted) return
    showError(e)
  } finally {
    if (run === ctl) run = null
  }
}

/** Ask the model, speak the reply sentence by sentence, and run its tags as the voice goes. */
async function answer(
  transcript: string,
  shots: ModelShots,
  ctl: AbortController,
  t0: number
): Promise<void> {
  const { signal } = ctl
  const settings = getSettings()
  if (lastTurnAt && Date.now() - lastTurnAt > IDLE_RESET_MS) newConversation()
  const messages = buildMessages(transcript, shots.screens, history)
  const screens: ScreenInfo[] = shots.screens
  const id = ++runId
  const parser = new ReplyParser()
  const shown: string[] = []
  let voiceStarted = false
  let units = 0

  // A stream error stops the voice at once, but it must not look like a user interrupt.
  const speechCtl = new AbortController()
  signal.addEventListener('abort', () => speechCtl.abort(), { once: true })
  const session = new SpeechSession({
    run: id,
    signal: speechCtl.signal,
    send: sendClip,
    speak: async (text, sig) => {
      try {
        return await client.speak(settings.ttsModel, settings.ttsVoice, text, sig)
      } catch (e) {
        if (sig.aborted) throw e
        throw new Error(userMessage(toAppError(e, 'tts')), { cause: e })
      }
    },
    onStart: (unit) => {
      if (!voiceStarted) {
        voiceStarted = true
        state('speaking')
      }
      if (unit.text) shown.push(unit.text)
      if (settings.showCaptions && shown.length > 0) {
        sendBubble({ text: shown.join(' '), kind: 'answer', sticky: true })
      }
      runTags(unit, screens)
    }
  })
  speech = session

  const t1 = Date.now()
  let first = true
  try {
    for await (const delta of client.chatStream(settings.chatModel, messages, { signal })) {
      if (first) {
        first = false
        log('loop', 'first text', `${Date.now() - t1}ms`)
      }
      for (const unit of parser.push(delta)) {
        units++
        session.enqueue(unit)
      }
    }
    for (const unit of parser.end()) {
      units++
      session.enqueue(unit)
    }
    // A reply with only tags is fine. A reply with nothing in it is an error.
    if (units === 0 && parser.suggestions.length === 0) {
      throw new AppError('server', 'The model returned an empty answer.', 'chat')
    }
  } catch (e) {
    session.finish()
    speechCtl.abort()
    sendStopAudio()
    throw e
  }
  session.finish()
  log('loop', 'answer', `${Date.now() - t1}ms`, JSON.stringify(parser.spoken))
  history = [...history, { user: transcript, assistant: parser.spoken || 'Here.' }].slice(
    -HISTORY_TURNS
  )
  lastTurnAt = Date.now()

  const result = await session.done
  if (signal.aborted) return
  state('idle')
  if (result.problem) {
    sendBubble({ text: `${parser.spoken}\n\n(${result.problem})`, kind: 'error', ttlMs: 9000 })
    log('loop', 'voice problem', result.problem)
  } else if (settings.showCaptions && parser.spoken) {
    sendBubble({ text: parser.spoken, kind: 'answer', ttlMs: 1200 })
  }
  if (settings.showSuggestions && parser.suggestions.length > 0) showPills(parser.suggestions)
  setStatus('last', `ok ${Date.now() - t0}ms`)
}

/** Draw the tags of one sentence. */
function runTags(unit: SpokenUnit, screens: ScreenInfo[]): void {
  const items: AnnotationItem[] = []
  for (const tag of unit.tags) {
    const r = resolveTag(tag, screens)
    if (!r) {
      log('loop', 'tag for an unknown screen, skipped', tag.kind, tag.screen ?? '-')
      continue
    }
    items.push({ ...r.annotation, id: nextAnnotation++ })
    if (r.fly && r.annotation.shape.kind === 'ring') {
      const { x, y } = r.annotation.shape
      sendPoint({ displayId: r.annotation.displayId, x, y, holdMs: POINT_HOLD_MS })
    }
  }
  if (items.length > 0) {
    sendAnnotations(items)
    debugShotOverlay()
  }
}
