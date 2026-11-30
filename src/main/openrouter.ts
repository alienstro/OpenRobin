/**
 * Minimal OpenRouter client (chat completions, speech-to-text, text-to-speech, key check).
 * Deliberately free of Electron imports so it can be unit-tested with a fake `fetch`.
 * The API key is only ever put in the Authorization header; it is never logged.
 */
import { AppError, apiMessage, bodyCode, kindForStatus, type Stage } from '../shared/errors'
import { REPLY_SCHEMA } from '../shared/pointing'

export const DEFAULT_BASE_URL = 'https://openrouter.ai/api/v1'

export interface ClientOptions {
  /** Returns the key at call time (so a settings change applies immediately). Null = none set. */
  getKey: () => string | null
  /** Override for tests / a local mock server (OPENROBIN_OPENROUTER_URL). */
  baseUrl?: string
  fetch?: typeof fetch
  timeoutMs?: number
}

export interface KeyInfo {
  label: string
  /** Credits used so far (USD), if reported. */
  usage: number | null
  /** Spend limit (USD) or null for unlimited. */
  limit: number | null
  limitRemaining: number | null
  isFreeTier: boolean
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content:
    | string
    | Array<{ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }>
}

export class OpenRouterClient {
  private readonly baseUrl: string
  private readonly doFetch: typeof fetch
  private readonly timeoutMs: number

  constructor(private readonly opts: ClientOptions) {
    this.baseUrl = (opts.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, '')
    this.doFetch = opts.fetch ?? fetch
    this.timeoutMs = opts.timeoutMs ?? 45_000
  }

  /** GET /key: validates the key and reports the remaining credit. */
  async keyInfo(keyOverride?: string, signal?: AbortSignal): Promise<KeyInfo> {
    const res = await this.send('key', 'GET', '/key', undefined, signal, keyOverride)
    const body = (await res.json().catch(() => ({}))) as { data?: Record<string, unknown> }
    const d = body.data ?? {}
    const num = (v: unknown): number | null => (typeof v === 'number' ? v : null)
    return {
      label: typeof d['label'] === 'string' ? d['label'] : '',
      usage: num(d['usage']),
      limit: num(d['limit']),
      limitRemaining: num(d['limit_remaining']),
      isFreeTier: d['is_free_tier'] === true
    }
  }

  /** POST /audio/transcriptions with base64 WAV. Returns the transcript (may be empty). */
  async transcribe(
    model: string,
    wav: Uint8Array,
    signal?: AbortSignal,
    language?: string
  ): Promise<string> {
    const res = await this.send(
      'stt',
      'POST',
      '/audio/transcriptions',
      {
        model,
        input_audio: { data: Buffer.from(wav).toString('base64'), format: 'wav' },
        ...(language ? { language } : {})
      },
      signal
    )
    const body = (await res.json().catch(() => ({}))) as { text?: unknown }
    return typeof body.text === 'string' ? body.text.trim() : ''
  }

  /**
   * POST /chat/completions. With `schema` set, asks for strict structured output; callers
   * should still parse tolerantly (see parseReply). Returns the assistant text.
   */
  async chat(
    model: string,
    messages: ChatMessage[],
    opts: { schema?: boolean; maxTokens?: number; signal?: AbortSignal } = {}
  ): Promise<string> {
    const payload: Record<string, unknown> = {
      model,
      messages,
      max_tokens: opts.maxTokens ?? 700,
      stream: false
    }
    if (opts.schema) {
      payload['response_format'] = {
        type: 'json_schema',
        json_schema: { name: 'buddy_reply', strict: true, schema: REPLY_SCHEMA }
      }
    }
    const res = await this.send('chat', 'POST', '/chat/completions', payload, opts.signal)
    const body = (await res.json().catch(() => ({}))) as ChatBody
    // Errors can also arrive inside a 200 response.
    const err = body.error ?? body.choices?.[0]?.error
    if (err)
      throw this.fromBody('chat', typeof err.code === 'number' ? err.code : 500, { error: err })
    const content = body.choices?.[0]?.message?.content
    const text = Array.isArray(content)
      ? content.map((p) => (typeof p?.text === 'string' ? p.text : '')).join('')
      : (content ?? '')
    if (!text.trim()) throw new AppError('server', 'The model returned an empty answer.', 'chat')
    return text
  }

  /** POST /audio/speech. Returns mp3 bytes. */
  async speak(
    model: string,
    voice: string,
    text: string,
    signal?: AbortSignal
  ): Promise<Uint8Array> {
    const res = await this.send(
      'tts',
      'POST',
      '/audio/speech',
      { model, input: text, voice, response_format: 'mp3' },
      signal
    )
    const type = res.headers.get('content-type') ?? ''
    if (type.includes('json')) {
      // A JSON body on a 200 is an error envelope, not audio.
      const body = (await res.json().catch(() => ({}))) as unknown
      throw this.fromBody('tts', bodyCode(body) ?? 500, body)
    }
    return new Uint8Array(await res.arrayBuffer())
  }

  private fromBody(stage: Stage, status: number, body: unknown): AppError {
    return new AppError(kindForStatus(status), apiMessage(body) ?? `HTTP ${status}`, stage, status)
  }

  private async send(
    stage: Stage,
    method: 'GET' | 'POST',
    path: string,
    json: unknown,
    signal?: AbortSignal,
    keyOverride?: string
  ): Promise<Response> {
    const key = keyOverride ?? this.opts.getKey()
    if (!key) throw new AppError('no-key', 'No API key', stage)
    const timeout = AbortSignal.timeout(this.timeoutMs)
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout
    let res: Response
    try {
      res = await this.doFetch(this.baseUrl + path, {
        method,
        headers: {
          Authorization: `Bearer ${key}`,
          ...(json !== undefined ? { 'Content-Type': 'application/json' } : {}),
          'X-Title': 'OpenRobin'
        },
        ...(json !== undefined ? { body: JSON.stringify(json) } : {}),
        signal: combined
      })
    } catch (e) {
      if (signal?.aborted) throw e // caller cancelled: let the abort propagate untouched
      if (timeout.aborted) throw new AppError('timeout', 'Timed out', stage)
      throw new AppError('network', (e as Error).message, stage)
    }
    if (!res.ok) {
      const body = (await res.json().catch(() => undefined)) as unknown
      throw this.fromBody(stage, res.status, body)
    }
    return res
  }
}

interface ChatBody {
  error?: { code?: number; message?: string }
  choices?: Array<{
    message?: { content?: string | Array<{ text?: string }> | null }
    error?: { code?: number; message?: string }
  }>
}
