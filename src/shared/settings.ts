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
}

export const DEFAULT_SETTINGS: Settings = {
  chatModel: 'anthropic/claude-sonnet-5.5',
  sttModel: 'openai/gpt-4o-mini-transcribe',
  ttsModel: 'hexgrad/kokoro-82m',
  ttsVoice: 'af_heart',
  followCursor: true,
  showCaptions: true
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
  for (const k of ['followCursor', 'showCaptions'] as const) {
    if (typeof o[k] === 'boolean') out[k] = o[k]
  }
  return out
}
