import { app } from 'electron'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { AppError, toAppError, userMessage } from '../shared/errors'
import { DOODLE_GRACE_MS, resolveTag, speechTiedIds, type ScreenInfo } from '../shared/annotations'
import type { Gray } from '../shared/locate'
import { ReplyParser, type SpokenUnit } from '../shared/reply'
import { walkIntent } from '../shared/walkthrough'
import { directCommand, type DirectCommand } from '../shared/agent-direct'
import { approvalIntent } from '../shared/agent-voice'
import type { AgentCardAction, AnnotationItem, BuddyState, MicResult } from '../shared/ipc'
import { captureForModel, type ModelShots } from './capture'
import { getLastPointer } from './cursor'
import { getApiKey } from './keystore'
import { log } from './log'
import { OpenRouterClient, type ChatMessage } from './openrouter'
import {
  getOverlay,
  onClipEvent,
  sendAnnotationDrops,
  sendAnnotations,
  sendBubble,
  sendBuddyState,
  sendClip,
  sendMic,
  sendPoint,
  sendStopAudio,
  stopMic
} from './overlay'
import { closePanel, closeResultCard, openAskBox, showPills, showResultCard } from './panel'
import { buildMessages, buildSummaryMessages, type Turn } from './prompt'
import { getSettings } from './settings-store'
import { SpeechSession } from './speech'
import { MemoryStore } from './memory-store'
import { track, trackedIds, untrack } from './tracker'
import { t, type MessageKey } from '../shared/i18n'
import { createDetector, speechDetector, WakeCapture, resolveWake, type PendingWake } from './wake'
import { voice } from './voice'
import {
  advance,
  endWalk,
  initWalk,
  interruptWalk,
  isWalking,
  onWalkAction,
  resumeWalk,
  startWalk,
  stopWalk,
  walkContext,
  walkMarkerIds,
  type ReplyHooks,
  type ReplyOutcome
} from './walk'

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

/** The long-term memory (PROFILE.md and the history file). Created in `initLoop`. */
let memory = new MemoryStore('')
export const getMemory = (): MemoryStore => memory
/** A quiet conversation is summarized for the memory after this time. */
const SUMMARY_IDLE_MS = Number(process.env['OPENROBIN_SUMMARY_IDLE_MS']) || 3 * 60 * 1000
const MAX_PENDING_TURNS = 12
/** Turns not yet summarized for the memory. */
let pending: Turn[] = []
let summaryTimer: NodeJS.Timeout | undefined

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
let onActivity: (label: string | null) => void = () => undefined

export function initLoop(deps: {
  openSettings: () => void
  setStatus: (k: string, v: string) => void
  /** Human-readable activity for the tray ("Ready", "Listening…", …). */
  onActivity: (label: string | null) => void
}): void {
  onActivity = deps.onActivity
  openSettings = deps.openSettings
  setStatus = deps.setStatus
  onClipEvent((e) => speech?.handle(e))
  memory = new MemoryStore(join(app.getPath('userData'), 'memory'))
  initWalk({
    capture: () => capture(),
    runReply: (messages, shots, ctl, mode, hooks) => runReply(messages, shots, ctl, mode, hooks),
    memory: (q) => recall(q),
    language: () => voice().answerLanguage,
    fail: (e) => showError(e)
  })
}

export { onWalkAction, stopWalk }

/**
 * What the voice loop needs from the agent. The agent registers it, because the agent imports
 * this file. A user who takes over (tray, hotkey) stops the job; voice starts and answers it.
 */
export interface JobControl {
  stop(reason: 'tray' | 'hotkey'): void
  /** Starts a job. Returns the reason why it cannot start, or null. */
  start(task: string, direct?: DirectCommand): Promise<string | null>
  /** True while an action waits for the answer of the user. */
  isAsking(): boolean
  answer(action: AgentCardAction): void
}
let jobs: JobControl = {
  stop: () => undefined,
  start: () => Promise.resolve(null),
  isAsking: () => false,
  answer: () => undefined
}
export function setJobControl(control: JobControl): void {
  jobs = control
}
/** This key press answers the approval prompt of a job. It is not a new question (ADR 0015). */
let answering = false

/** The memory block for this question, or null (memory off, or nothing known). */
async function recall(query: string): Promise<string | null> {
  if (!getSettings().memoryEnabled) return null
  try {
    return await memory.recall(query)
  } catch (e) {
    log('memory', 'recall failed:', (e as Error).message)
    return null
  }
}

/**
 * Turn the turns since the last note into one short note for the memory. It sends text only,
 * and only when the user keeps memory on. A failure is logged and never shown.
 */
export async function summarizeConversation(): Promise<void> {
  clearTimeout(summaryTimer)
  const turns = pending
  pending = []
  const settings = getSettings()
  if (!settings.memoryEnabled || turns.length === 0 || !getApiKey()) return
  try {
    let text = ''
    for await (const d of client.chatStream(settings.chatModel, buildSummaryMessages(turns))) {
      text += d
    }
    text = text.trim()
    if (!text || /^none\b/i.test(text)) return
    await memory.addSummary(text)
    log('memory', 'summary saved', text.length)
  } catch (e) {
    log('memory', 'summary failed:', (e as Error).message)
  }
}

const ACTIVITY = {
  idle: 'activity.idle',
  listening: 'activity.listening',
  thinking: 'activity.thinking',
  speaking: 'activity.speaking'
} as const satisfies Record<BuddyState, MessageKey>
const state = (s: BuddyState): void => {
  sendBuddyState(s)
  onActivity(s === 'idle' ? null : t(ACTIVITY[s]))
}

/** Forget the conversation so far (tray "New conversation", or after IDLE_RESET_MS). */
export function newConversation(): void {
  void summarizeConversation()
  history = []
  lastTurnAt = 0
  log('loop', 'new conversation')
}

/** True while an answer runs or the microphone records. A routine waits for it. */
export const answerActive = (): boolean => run !== null || recording || wakeCapture.active

/** Stop whatever the buddy is doing right now (tray "Stop"). */
export function stopAll(): void {
  jobs.stop('tray')
  cancelCurrent(true)
  state('idle')
}

/**
 * Stop the voice, the drawings, the pills and the open question box. A walkthrough goes on
 * (`resumeWalk` shows its card again) unless `endsWalk` is true.
 */
function cancelCurrent(endsWalk = false): void {
  clearReview()
  resetWake()
  run?.abort()
  run = null
  speech = null
  sendStopAudio()
  sendPoint(null)
  sendAnnotations(null)
  sendBubble(null)
  closePanel()
  if (!endsWalk) interruptWalk()
  const keep = new Set(endsWalk ? [] : walkMarkerIds())
  for (const id of trackedIds()) if (!keep.has(id)) untrack(id)
  if (endsWalk) endWalk()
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
  if (!file) return
  setTimeout(() => {
    // Get the overlay at the time of the shot, because the window can be gone by then (issue 24).
    void getOverlay()
      ?.webContents.capturePage()
      .then((img) => writeFile(file, img.toPNG()))
      .catch(() => undefined)
  }, delayMs)
}

const capture = (pointer = getLastPointer()): Promise<ModelShots> =>
  captureForModel(join(app.getPath('userData'), 'captures'), pointer).catch((e) => {
    throw new AppError('capture', (e as Error).message, 'capture')
  })

const wakeFolder = () =>
  join(app.isPackaged ? process.resourcesPath : app.getAppPath(), 'wake-model')
let voiceActivity: ReturnType<typeof speechDetector> | undefined
const wakeCapture = new WakeCapture((frame) => {
  if (!frame && !voiceActivity) return false
  voiceActivity ??= speechDetector(wakeFolder())
  return voiceActivity(frame)
})
let detect: ReturnType<typeof createDetector> | undefined
let wakeTimeout: NodeJS.Timeout | undefined
let detectStop: ReturnType<typeof createDetector> | undefined
let streaming: 'wake' | 'stop' | undefined
let pendingWake: PendingWake | undefined
let reviewTimer: NodeJS.Timeout | undefined

function clearReview(): void {
  clearTimeout(reviewTimer)
  pendingWake = undefined
}

export function resetWake(): void {
  clearTimeout(wakeTimeout)
  if (streaming || !getSettings().wakeWord) clearReview()
  if (streaming === 'wake') detect?.(null)
  if (streaming === 'stop') detectStop?.(null)
  streaming = undefined
  if (wakeCapture.active) state('idle')
  wakeCapture.reset()
}

export function wakeFrame(frame: Float32Array, jobRunning: boolean): void {
  if (recording) {
    if (streaming) resetWake()
    return
  }
  try {
    // ADR 0027. During a job or an answer, only the local stop detector receives audio.
    const mode = run || jobRunning ? 'stop' : 'wake'
    if (streaming && streaming !== mode) resetWake()
    streaming = mode
    if (mode === 'stop') {
      detectStop ??= createDetector(wakeFolder(), 'stop')
      if (detectStop(frame)) stopAll()
      return
    }
    detect ??= createDetector(wakeFolder())
    const detected = !wakeCapture.active && detect(frame)
    const result = wakeCapture.feed(frame, detected)
    if (detected) {
      state('listening')
      sendMic({ cmd: 'chime' })
      wakeTimeout = setTimeout(resetWake, 61000)
    }
    if (!result) return
    const pending = pendingWake
    resetWake()
    if (result !== 'cancel' && result.ok) void processWake(result.wav, pending)
  } catch (e) {
    detect = detectStop = undefined
    resetWake()
    sendMic({ cmd: 'wake-off' })
    showError(e)
  }
}

async function processWake(wav: Uint8Array, pending?: PendingWake): Promise<void> {
  const ctl = new AbortController()
  run = ctl
  state('thinking')
  try {
    const transcript = await client.transcribe(
      getSettings().sttModel,
      wav,
      ctl.signal,
      voice().sttLanguage
    )
    if (ctl.signal.aborted) return
    const settings = getSettings()
    if (!settings.wakeWord) {
      state('idle')
      return
    }
    const command = resolveWake(transcript, settings.showCaptions ? pending : undefined)
    if (!command || !('text' in command)) {
      state('idle')
      if (command && 'cancelled' in command) {
        sendBubble(null)
        return
      }
      if (command && settings.showCaptions) {
        const ttlMs = 20000
        pendingWake = { text: command.review, expires: Date.now() + ttlMs }
        reviewTimer = setTimeout(clearReview, ttlMs)
        sendBubble({ text: t('loop.wakeReview', { request: command.review }), kind: 'info', ttlMs })
        return
      }
      sendBubble({
        text: t(transcript.trim() ? 'loop.wakeRetry' : 'loop.wakeQuiet'),
        kind: 'info',
        ttlMs: 5500
      })
      return
    }
    if ((await handleWalkIntent(command.text)) || ctl.signal.aborted) return
    closeResultCard()
    const direct = isWalking() ? undefined : directCommand(command.text)
    if (direct) {
      await startDirect(command.text, direct)
    } else if (command.task) {
      state('idle')
      const error = await jobs.start(command.text)
      if (error) sendBubble({ text: error, kind: 'error', ttlMs: 9000 })
    } else {
      const t0 = Date.now()
      const shots = await capture()
      if (!ctl.signal.aborted) await answer(command.text, shots, ctl, t0)
    }
  } catch (e) {
    if (!ctl.signal.aborted) showError(e)
  } finally {
    finishRun(ctl)
  }
}

/** Hotkey pressed: start listening (and cancel whatever the buddy was still doing). */
export function pttDown(): void {
  // A press while an action waits is the answer: the job, its card and its ring stay.
  answering = jobs.isAsking()
  if (!answering) {
    jobs.stop('hotkey')
    cancelCurrent()
  }
  if (!getApiKey()) {
    showError(new AppError('no-key', 'No API key', 'key'))
    return
  }
  recording = true
  sendMic({ cmd: 'start' })
  state('listening')
}

/** A direct command of the user (ADR 0020, ADR 0021): one job action, no model request. */
async function startDirect(text: string, direct: DirectCommand): Promise<boolean> {
  state('idle')
  const error = await jobs.start(text, direct)
  if (error) sendBubble({ text: error, kind: 'error', ttlMs: 9000 })
  return !error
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
      throw new AppError('mic', t('mic.silent'), 'mic')
    }
    state('thinking')
    const t0 = Date.now()
    if (answering) {
      const heard = await client.transcribe(settings.sttModel, rec.wav, signal, voice().sttLanguage)
      if (!signal.aborted) answerApproval(heard)
      return
    }
    const heard = client.transcribe(settings.sttModel, rec.wav, signal, voice().sttLanguage)
    const shots = capture().then(
      (value) => ({ value }),
      (error) => ({ error })
    )
    const transcript = await heard
    if (signal.aborted) return
    log('loop', 'heard', JSON.stringify(transcript), `${Date.now() - t0}ms`)
    if (!transcript) {
      state('idle')
      sendBubble({
        text: t('loop.noSpeech'),
        kind: 'info',
        ttlMs: 4000
      })
      return
    }
    if (await handleWalkIntent(transcript)) return
    if (signal.aborted) return
    const direct = isWalking() ? undefined : directCommand(transcript)
    if (direct) {
      await startDirect(transcript, direct)
      return
    }
    const result = await shots
    if (signal.aborted) return
    if ('error' in result) throw result.error
    await answer(transcript, result.value, ctl, t0)
  } catch (e) {
    if (signal.aborted) return
    showError(e)
  } finally {
    finishRun(ctl)
  }
}

/**
 * A spoken answer to the approval prompt. Other words leave the prompt open, and its timeout
 * still counts as Deny. A prompt that ended while the user spoke takes no answer, except "stop".
 */
function answerApproval(heard: string): void {
  log('loop', 'approval heard', JSON.stringify(heard))
  state('idle')
  const action = approvalIntent(heard)
  // "Stop" always stops, also when the card got an answer while the user spoke.
  if (action === 'stop') return jobs.stop('hotkey')
  if (!jobs.isAsking()) return
  if (action) jobs.answer(action)
  else sendBubble({ text: t('agent.sayAnswer'), kind: 'info', ttlMs: 5000 })
}

/**
 * "Next" and "stop" during a walkthrough are commands, not questions. Returns true when the
 * text was one. It makes no model call.
 */
async function handleWalkIntent(text: string): Promise<boolean> {
  if (!isWalking()) return false
  const intent = walkIntent(text)
  if (!intent) return false
  log('loop', 'walk command', intent)
  state('idle')
  if (intent === 'next') advance('voice')
  else stopWalk()
  return true
}

/** The user closed the question box with no question: a walkthrough shows its card again. */
export function panelDismissed(): void {
  if (isWalking() && !run) resumeWalk()
}

/** A run ended. A walkthrough that waited for it shows its card again. */
function finishRun(ctl: AbortController): void {
  if (run !== ctl) return
  run = null
  if (isWalking()) resumeWalk()
}

/** Open the box for a typed question (double tap, shortcut or tray). It stops the voice first. */
export function openTyped(): void {
  jobs.stop('hotkey')
  cancelCurrent()
  state('idle')
  if (!getApiKey()) {
    showError(new AppError('no-key', 'No API key', 'key'))
    return
  }
  openAskBox()
}

/** The user typed a question (or clicked a pill): same loop, no microphone. */
/** Resolves to true when the answer finished with no error (the tour uses it). */
/** `typed` is false for a pill: model text never becomes a direct command (ADR 0021). */
export async function askText(text: string, typed = true): Promise<boolean> {
  const question = text.trim()
  if (!question) return false
  if (await handleWalkIntent(question)) {
    closePanel()
    return true
  }
  jobs.stop('hotkey')
  cancelCurrent()
  if (!getApiKey()) {
    showError(new AppError('no-key', 'No API key', 'key'))
    return false
  }
  const ctl = new AbortController()
  run = ctl
  const { signal } = ctl
  try {
    state('thinking')
    const t0 = Date.now()
    // The question box must be gone before the screenshot, and before a key goes to the focused app.
    await new Promise((r) => setTimeout(r, PANEL_GONE_MS))
    if (signal.aborted) return false
    const direct = typed && !isWalking() ? directCommand(question) : undefined
    if (direct) return await startDirect(question, direct)
    const shots = await capture()
    if (signal.aborted) return false
    log('loop', 'typed', JSON.stringify(question))
    await answer(question, shots, ctl, t0)
    return !signal.aborted
  } catch (e) {
    if (!signal.aborted) showError(e)
    return false
  } finally {
    finishRun(ctl)
  }
}

/** Keep a turn for the follow-up questions, and `note` for the memory when it is on. */
function keepTurn(turn: Turn, note = turn): void {
  history = [...history, turn].slice(-HISTORY_TURNS)
  lastTurnAt = Date.now()
  if (!getSettings().memoryEnabled) return
  pending = [...pending, note].slice(-MAX_PENDING_TURNS)
  clearTimeout(summaryTimer)
  summaryTimer = setTimeout(() => void summarizeConversation(), SUMMARY_IDLE_MS)
  summaryTimer.unref()
}

/**
 * A job ended with an answer (ADR 0029): show it in a card that stays, and say it. The text comes
 * from the last step of the job, so this makes no model request. The tags in it do nothing.
 */
export async function tellResult(task: string, text: string, suggestions: string[]): Promise<void> {
  // The user already asks something else: do not talk over it.
  if (run || recording) return sendBubble({ text, kind: 'info', ttlMs: 9000 })
  if (lastTurnAt && Date.now() - lastTurnAt > IDLE_RESET_MS) newConversation()
  // The text can come from a web page, so the long-term memory gets only the task.
  keepTurn({ user: task, assistant: text }, { user: task, assistant: 'The job is done.' })
  const ctl = new AbortController()
  run = ctl
  showResultCard(text, getSettings().showSuggestions ? suggestions : [])
  try {
    await runReply(text, { screens: [], frames: new Map() }, ctl, 'result')
  } catch (e) {
    if (!ctl.signal.aborted) showError(e)
  } finally {
    finishRun(ctl)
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
  const memoryOn = settings.memoryEnabled
  const block = await recall(transcript)
  if (signal.aborted) return
  const messages = buildMessages(transcript, shots.screens, history, {
    memory: block,
    memoryOn,
    walk: walkContext(),
    language: voice().answerLanguage
  })
  const out = await runReply(messages, shots, ctl, 'answer', {
    onText: (parser) => {
      // The text is complete (the voice may still talk): keep the turn for follow-up questions.
      keepTurn({ user: transcript, assistant: parser.spoken || 'Here.' })
      if (memoryOn && parser.remembered.length > 0) {
        void memory
          .remember(parser.remembered)
          .then((changed) => changed && log('memory', 'profile updated', parser.remembered.length))
          .catch((e: Error) => log('memory', 'save failed:', e.message))
      }
    }
  })
  if (signal.aborted) return
  const plan = out.parser.plan
  if (plan && !isWalking()) void startWalk(plan)
  // The voice has ended here, so the job does not cut "On it." short.
  const task = out.parser.job
  if (task) {
    const error = await jobs.start(task)
    if (error) sendBubble({ text: error, kind: 'error', ttlMs: 9000 })
  }
  setStatus('last', `ok ${Date.now() - t0}ms`)
}

type ReplyMode = 'answer' | 'step' | 'result'
type Shots = Pick<ModelShots, 'screens' | 'frames'>

/**
 * Stream one reply, speak it sentence by sentence and run its tags as the voice reaches them.
 * In 'step' mode the shapes stay until the walkthrough removes them, and no pills show.
 * In 'result' mode `messages` is the text itself, and the result card shows it (ADR 0029).
 */
async function runReply(
  messages: ChatMessage[] | string,
  shots: Shots,
  ctl: AbortController,
  mode: ReplyMode,
  hooks: ReplyHooks = {}
): Promise<ReplyOutcome> {
  const { signal } = ctl
  const settings = getSettings()
  const captions = settings.showCaptions && mode !== 'result'
  const id = ++runId
  const parser = new ReplyParser()
  const shown: string[] = []
  const items: AnnotationItem[] = []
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
        return await client.speak(settings.ttsModel, voice().ttsVoice, text, sig)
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
      if (captions && shown.length > 0) {
        sendBubble({ text: shown.join(' '), kind: 'answer', sticky: true })
      }
      const made = runTags(unit, shots, mode)
      items.push(...made)
      if (made.length > 0) hooks.onItems?.(made)
    }
  })
  speech = session

  const t1 = Date.now()
  let first = true
  try {
    const deltas =
      typeof messages === 'string'
        ? [messages]
        : client.chatStream(settings.chatModel, messages, { signal })
    for await (const delta of deltas) {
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
    const empty =
      units === 0 &&
      parser.suggestions.length === 0 &&
      !parser.plan &&
      !parser.skip &&
      !parser.allDone &&
      !parser.job &&
      parser.remembered.length === 0
    if (empty) throw new AppError('server', 'The model returned an empty answer.', 'chat')
  } catch (e) {
    session.finish()
    speechCtl.abort()
    sendStopAudio()
    clearDoodlesLater(items, mode)
    throw e
  }
  session.finish()
  log(
    'loop',
    mode === 'step' ? 'step' : 'answer',
    `${Date.now() - t1}ms`,
    JSON.stringify(parser.spoken)
  )
  hooks.onText?.(parser)

  const result = await session.done
  // Done, error or abort: the doodles of this answer clear (ADR 0014).
  clearDoodlesLater(items, mode)
  if (signal.aborted) return { parser, problem: null, items }
  state('idle')
  if (result.problem) {
    sendBubble({ text: `${parser.spoken}\n\n(${result.problem})`, kind: 'error', ttlMs: 9000 })
    log('loop', 'voice problem', result.problem)
  } else if (captions && parser.spoken) {
    sendBubble({ text: parser.spoken, kind: 'answer', ttlMs: 1200 })
  }
  const walking = mode === 'step' || isWalking() || parser.plan !== null
  if (!walking && settings.showSuggestions && parser.suggestions.length > 0) {
    showPills(parser.suggestions)
  }
  return { parser, problem: result.problem ?? null, items }
}

/** Clear the doodles of an answer a short time after its speech ends. A step keeps them. */
function clearDoodlesLater(items: AnnotationItem[], mode: ReplyMode): void {
  const ids = mode === 'answer' ? speechTiedIds(items) : []
  if (ids.length > 0) setTimeout(() => sendAnnotationDrops(ids), DOODLE_GRACE_MS)
}

/**
 * Draw the tags of one sentence. A shape that the watcher can follow has no fade timer: the
 * watcher moves it with its target and removes it. In 'step' mode every shape stays until the
 * step ends.
 */
function runTags(unit: SpokenUnit, shots: Shots, mode: ReplyMode): AnnotationItem[] {
  const screens: ScreenInfo[] = shots.screens
  const frames: Map<number, Gray> = shots.frames
  const pin = getSettings().pinAnnotations
  const items: AnnotationItem[] = []
  for (const tag of unit.tags) {
    const r = resolveTag(tag, screens)
    if (!r) {
      log('loop', 'tag for an unknown screen, skipped', tag.kind, tag.screen ?? '-')
      continue
    }
    const item: AnnotationItem = { ...r.annotation, id: nextAnnotation++ }
    if (mode === 'step') {
      track(item, screens, frames, true)
      item.holdMs = null
    } else if (item.shape.kind === 'doodle') {
      // A doodle stays while the robin speaks, with no pin (ADR 0014).
      item.holdMs = null
    } else if (pin && track(item, screens, frames)) {
      item.holdMs = null
    }
    items.push(item)
    if (r.fly && r.annotation.shape.kind === 'ring') {
      const { x, y } = r.annotation.shape
      sendPoint({ displayId: r.annotation.displayId, x, y, holdMs: POINT_HOLD_MS })
    }
  }
  if (items.length > 0) {
    sendAnnotations(items)
    debugShotOverlay()
  }
  return items
}
