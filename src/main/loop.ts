import { app } from 'electron'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { AppError, toAppError, userMessage } from '../shared/errors'
import { mapToOverlay, parseReply } from '../shared/pointing'
import type { BuddyState, MicResult } from '../shared/ipc'
import { captureForModel } from './capture'
import { getApiKey } from './keystore'
import { log } from './log'
import { OpenRouterClient } from './openrouter'
import {
  getOverlay,
  overlayBounds,
  playAudio,
  sendBubble,
  sendBuddyState,
  sendMic,
  sendPoint,
  sendStopAudio,
  stopMic
} from './overlay'
import { buildMessages, type Turn } from './prompt'
import { getSettings } from './settings-store'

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

let run: AbortController | null = null
/** True between key-down and key-up (the mic is open). */
let recording = false
let history: Turn[] = []
let lastTurnAt = 0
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

function cancelCurrent(): void {
  run?.abort()
  run = null
  sendStopAudio()
  sendPoint(null)
  sendBubble(null)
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

/** Dev: OPENROBIN_SHOT_AFTER_ANSWER=<file.png> saves the overlay mid-flight (proves the mapping). */
function debugShotOverlay(p: { x: number; y: number }): void {
  const file = process.env['OPENROBIN_SHOT_AFTER_ANSWER']
  const win = getOverlay()
  if (!file || !win) return
  log('loop', 'pointing at overlay px', p)
  setTimeout(() => {
    void win.webContents
      .capturePage()
      .then(() => new Promise((r) => setTimeout(r, 300)))
      .then(() => win.webContents.capturePage())
      .then((img) => writeFile(file, img.toPNG()))
  }, 1800)
}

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
    const [transcript, shot] = await Promise.all([
      client.transcribe(settings.sttModel, rec.wav, signal),
      captureForModel(join(app.getPath('userData'), 'captures')).catch((e) => {
        throw new AppError('capture', (e as Error).message, 'capture')
      })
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

    if (lastTurnAt && Date.now() - lastTurnAt > IDLE_RESET_MS) newConversation()
    const messages = buildMessages(transcript, shot.dataUrl, shot.sent, history)
    const t1 = Date.now()
    let raw: string
    try {
      raw = await client.chat(settings.chatModel, messages, { schema: true, signal })
    } catch (e) {
      // Some models/providers reject strict structured output: the prompt still asks for JSON.
      if (e instanceof AppError && e.kind === 'bad-request') {
        raw = await client.chat(settings.chatModel, messages, { schema: false, signal })
      } else throw e
    }
    if (signal.aborted) return
    const reply = parseReply(raw)
    log('loop', 'answer', `${Date.now() - t1}ms`, JSON.stringify(reply))
    const answer = reply.answer || reply.label || 'Here.'
    history = [...history, { user: transcript, assistant: answer }].slice(-HISTORY_TURNS)
    lastTurnAt = Date.now()

    if (reply.point) {
      const b = overlayBounds()
      const p = mapToOverlay(reply.point, shot.sent, { width: b.width, height: b.height })
      sendPoint({ ...p, label: reply.label, holdMs: 3500 })
      debugShotOverlay(p)
    }
    state('speaking')
    if (settings.showCaptions) sendBubble({ text: answer, kind: 'answer', sticky: true })

    let voiceNote = ''
    try {
      const mp3 = await client.speak(settings.ttsModel, settings.ttsVoice, answer, signal)
      if (signal.aborted) return
      const tp = Date.now()
      const playErr = await playAudio(mp3, signal)
      log('loop', 'played', `${mp3.length}B in ${Date.now() - tp}ms`, playErr ?? 'ok')
      if (playErr) voiceNote = `Couldn't play the voice: ${playErr}`
    } catch (e) {
      if (signal.aborted) return
      voiceNote = userMessage(toAppError(e, 'tts'))
      log('loop', 'tts failed', voiceNote)
    }
    if (signal.aborted) return
    state('idle')
    if (voiceNote) {
      sendBubble({ text: `${answer}\n\n(${voiceNote})`, kind: 'error', ttlMs: 9000 })
    } else {
      sendBubble({ text: answer, kind: 'answer', ttlMs: 1200 })
    }
    setStatus('last', `ok ${Date.now() - t0}ms`)
  } catch (e) {
    if (signal.aborted) return
    showError(e)
  } finally {
    if (run === ctl) run = null
  }
}
