import { DEFAULT_LIMITS } from './agent-job'
import { isTime } from './routines'
import { isLocale } from './i18n'
import { chordProblem, normalizeChord } from './chord'

/** User-editable settings (everything except the API key, which lives in the OS keychain). */
export interface Settings {
  /** Vision + answer model (OpenRouter slug). */
  chatModel: string
  /** Speech-to-text model. */
  sttModel: string
  /** Text-to-speech model. */
  ttsModel: string
  /** Voice id; voices are model-specific. */
  ttsVoice: string
  followCursor: boolean
  showCaptions: boolean
  /** Show follow-up questions as pills after an answer. */
  showSuggestions: boolean
  /** Key that you tap twice to type a question, or 'custom' for `askKeys`. */
  typedTrigger: TypedTrigger
  /** Push-to-talk keys as key names (ADR 0019). Empty means the default of the path. */
  pttKeys: string[]
  /** Ask-box keys for the 'custom' trigger (ADR 0019). Empty means Ctrl+Alt+A. */
  askKeys: string[]
  /** Keep short notes about the user between conversations (see docs/memory.md). */
  memoryEnabled: boolean
  /** Keep a ring, box or arrow on its target while the window scrolls or moves. */
  pinAnnotations: boolean
  /** The first-run tour was finished or skipped. */
  onboardingDone: boolean
  /** Agent job caps (see docs/agent.md): steps, tokens and cost in USD for one job. */
  agentMaxSteps: number
  agentMaxTokens: number
  agentMaxCostUsd: number
  /** Run each action of a job with no prompt (ADR 0017). Off by default. */
  agentAlwaysAllow: boolean
  /** Once a day, look at the screen and show up to 3 suggestions (docs/routines.md). */
  morningEnabled: boolean
  /** Local time of the morning suggestions, "HH:MM". */
  morningTime: string
  /** Check for a new version at start and once a day (docs/adr/0003). The app never installs one with no yes. */
  updateChecks: boolean
  /** The language of the app and of the voice answer: "auto" (the system language) or a locale code. */
  language: string
}

export const TYPED_TRIGGERS = [
  'double-ctrl',
  'double-alt',
  'double-shift',
  'custom',
  'off'
] as const
export type TypedTrigger = (typeof TYPED_TRIGGERS)[number]

export const DEFAULT_SETTINGS: Settings = {
  chatModel: 'anthropic/claude-sonnet-5.5',
  sttModel: 'openai/gpt-4o-mini-transcribe',
  ttsModel: 'hexgrad/kokoro-82m',
  ttsVoice: 'af_heart',
  followCursor: true,
  showCaptions: true,
  showSuggestions: true,
  typedTrigger: 'double-ctrl',
  pttKeys: [],
  askKeys: [],
  memoryEnabled: true,
  pinAnnotations: true,
  onboardingDone: false,
  agentMaxSteps: DEFAULT_LIMITS.maxSteps,
  agentMaxTokens: DEFAULT_LIMITS.maxTokens,
  agentMaxCostUsd: DEFAULT_LIMITS.maxCostUsd,
  agentAlwaysAllow: false,
  morningEnabled: false,
  morningTime: '09:00',
  updateChecks: true,
  language: 'auto'
}

/** Merge untrusted stored JSON over the defaults, keeping only known keys of the right type. */
export function normalizeSettings(raw: unknown): Settings {
  const out: Settings = { ...DEFAULT_SETTINGS }
  if (!raw || typeof raw !== 'object') return out
  const o = raw as Record<string, unknown>
  for (const k of ['chatModel', 'sttModel', 'ttsModel', 'ttsVoice'] as const) {
    const v = o[k]
    if (typeof v === 'string' && v.trim()) out[k] = v.trim()
  }
  // An empty voice means the model default (see docs/adr/0009).
  if (o.ttsVoice === '') out.ttsVoice = ''
  for (const k of [
    'followCursor',
    'showCaptions',
    'showSuggestions',
    'memoryEnabled',
    'pinAnnotations',
    'onboardingDone',
    'morningEnabled',
    'updateChecks',
    'agentAlwaysAllow'
  ] as const) {
    if (typeof o[k] === 'boolean') out[k] = o[k]
  }
  // The caps stay inside safe bounds: a stored 0 or a huge number must not remove a cap.
  const cap = (v: unknown, min: number, max: number, fallback: number): number =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback
  out.agentMaxSteps = Math.round(cap(o['agentMaxSteps'], 1, 100, out.agentMaxSteps))
  out.agentMaxTokens = Math.round(cap(o['agentMaxTokens'], 10_000, 2_000_000, out.agentMaxTokens))
  out.agentMaxCostUsd = cap(o['agentMaxCostUsd'], 0.05, 20, out.agentMaxCostUsd)
  if (isTime(o['morningTime'])) out.morningTime = o['morningTime']
  if (o['language'] === 'auto' || isLocale(o['language'])) out.language = o['language']
  const trigger = TYPED_TRIGGERS.find((t) => t === o['typedTrigger'])
  if (trigger) out.typedTrigger = trigger
  // A bad chord falls back to the default. Only the key hook takes a modifier-only chord.
  const ptt = normalizeChord(o['pttKeys'])
  if (ptt && !chordProblem(ptt, { modifierOnly: true })) out.pttKeys = ptt
  const ask = normalizeChord(o['askKeys'])
  // Only the stored keys: the default of push-to-talk depends on the path, and Save checks it.
  if (ask && !chordProblem(ask, { modifierOnly: false, other: out.pttKeys })) out.askKeys = ask
  return out
}
