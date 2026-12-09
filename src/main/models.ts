import { DEFAULT_BASE_URL } from './openrouter'
import type { ModelLists } from '../shared/ipc'
import type { ModelInfo } from '../shared/models'

/** Public model catalog (no key needed). */
async function fetchJson(url: string): Promise<{ data?: unknown[] }> {
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return (await res.json()) as { data?: unknown[] }
}

const infos = (list: unknown[]): ModelInfo[] =>
  list
    .map((m) => m as { id?: unknown; name?: unknown })
    .filter((m) => typeof m.id === 'string' && !m.id.endsWith(':batch'))
    .map((m) => ({
      id: m.id as string,
      name: typeof m.name === 'string' ? m.name : (m.id as string)
    }))

const sees = (m: unknown): boolean =>
  (
    (m as { architecture?: { input_modalities?: string[] } }).architecture?.input_modalities ?? []
  ).includes('image')

let cache: { at: number; lists: ModelLists } | null = null
const TTL_MS = 60 * 60 * 1000

/** Live catalog (public, no key needed), cached for an hour. Throws when offline. */
export async function listModels(base = DEFAULT_BASE_URL): Promise<ModelLists> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.lists
  const [chat, stt, tts] = await Promise.all([
    fetchJson(`${base}/models?output_modalities=text`),
    fetchJson(`${base}/models?output_modalities=transcription`),
    fetchJson(`${base}/models?output_modalities=speech`)
  ])
  const lists = {
    chat: infos((chat.data ?? []).filter(sees)),
    stt: infos(stt.data ?? []),
    tts: infos(tts.data ?? [])
  }
  cache = { at: Date.now(), lists }
  return lists
}

/** Voices are model-specific; the speech catalog lists them per model. */
export async function listVoices(ttsModel: string, base = DEFAULT_BASE_URL): Promise<string[]> {
  const url = `${base}/audio/speech/models/${ttsModel}`
  // A 404 means the model has no voice list (see docs/adr/0009).
  const body = (await fetchJson(url).catch((e: Error) => {
    if (e.message === 'HTTP 404') return {}
    throw e
  })) as unknown as {
    data?: {
      output_modalities?: Array<{ supported_parameters?: { voice?: { values?: string[] } } }>
    }
    output_modalities?: Array<{ supported_parameters?: { voice?: { values?: string[] } } }>
  }
  const mods = body.data?.output_modalities ?? body.output_modalities ?? []
  return mods.flatMap((m) => m.supported_parameters?.voice?.values ?? [])
}
