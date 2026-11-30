/** Model catalog helpers for the settings pickers. Pure: tested without Electron. */
export interface ModelInfo {
  id: string
  name: string
}

export type ModelKind = 'chat' | 'stt' | 'tts'

/** Built-in short lists, used when the live catalog can't be fetched. First entry = recommended. */
export const FALLBACK_MODELS: Record<ModelKind, ModelInfo[]> = {
  chat: [
    { id: 'anthropic/claude-sonnet-5.5', name: 'Anthropic: Claude Sonnet 5.5' },
    { id: 'anthropic/claude-haiku-5.5', name: 'Anthropic: Claude Haiku 5.5' },
    { id: 'anthropic/claude-opus-5.5', name: 'Anthropic: Claude Opus 5.5' },
    { id: 'anthropic/claude-fable-5.2', name: 'Anthropic: Claude Fable 5.2' }
  ],
  stt: [
    { id: 'openai/gpt-4o-mini-transcribe', name: 'OpenAI: GPT-4o mini Transcribe' },
    { id: 'openai/whisper-large-v3-turbo', name: 'OpenAI: Whisper Large v3 Turbo' },
    { id: 'openai/gpt-4o-transcribe', name: 'OpenAI: GPT-4o Transcribe' },
    { id: 'elevenlabs/scribe-v2', name: 'ElevenLabs: Scribe v2' },
    { id: 'deepgram/nova-3', name: 'Deepgram: Nova 3' }
  ],
  tts: [
    { id: 'hexgrad/kokoro-82m', name: 'hexgrad: Kokoro 82M' },
    { id: 'google/gemini-3.8-flash-tts', name: 'Google: Gemini 3.8 Flash TTS' },
    { id: 'mistralai/voxtral-mini-tts-2603', name: 'Mistral: Voxtral Mini TTS' },
    { id: 'elevenlabs/eleven-flash-v2.5', name: 'ElevenLabs: Eleven Flash v2.5' },
    { id: 'deepgram/aura-2', name: 'Deepgram: Aura 2' }
  ]
}

export const MAX_SHOWN = 5

/** Case-insensitive match on id and display name; every whitespace-separated term must match. */
export function filterModels(query: string, models: ModelInfo[], limit = MAX_SHOWN): ModelInfo[] {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (terms.length === 0) return models.slice(0, limit)
  const hay = (m: ModelInfo): string => `${m.id} ${m.name}`.toLowerCase()
  return models.filter((m) => terms.every((t) => hay(m).includes(t))).slice(0, limit)
}

/** Suggested picks: the fallback list restricted to models the live catalog really has. */
export function suggestions(kind: ModelKind, live: ModelInfo[] | null): ModelInfo[] {
  const base = FALLBACK_MODELS[kind]
  if (!live || live.length === 0) return base.slice(0, MAX_SHOWN)
  const known = new Map(live.map((m) => [m.id, m]))
  const picked = base.map((m) => known.get(m.id)).filter((m): m is ModelInfo => !!m)
  return (picked.length ? picked : live).slice(0, MAX_SHOWN)
}
