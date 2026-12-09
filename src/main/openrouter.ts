/**
 * Minimal OpenRouter client (chat completions, speech-to-text, text-to-speech, key check).
 * Deliberately free of Electron imports so it can be unit-tested with a fake `fetch`.
 * The API key is only ever put in the Authorization header; it is never logged.
 */
import { AppError, apiMessage, bodyCode, kindForStatus, type Stage } from '../shared/errors'
import { parseChatChunk, readSse } from '../shared/sse'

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

/** The result of a chat call with no stream. */
export interface ChatResult {
  text: string
  /** Tokens of the prompt and the reply. */
  tokens: number
  /** Cost in USD, when OpenRouter reports it. */
  costUsd: number | null
}

/**
 * The cost of one call in USD, or null when OpenRouter reports none. With a BYOK key (the
 * user's own provider key) `cost` is only the OpenRouter fee, often 0. The provider charge is
 * in `cost_details.upstream_inference_cost`, so the sum is the real cost (issue 12).
 */
export function usageCost(u: {
  cost?: unknown
  is_byok?: unknown
  cost_details?: { upstream_inference_cost?: unknown }
}): number | null {
  const num = (v: unknown): number | null =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null
  const fee = num(u.cost)
  // Without BYOK, `cost` already holds the provider charge. Do not count it twice.
  const upstream = u.is_byok === true ? num(u.cost_details?.upstream_inference_cost) : null
  if (fee === null && upstream === null) return null
  return (fee ?? 0) + (upstream ?? 0)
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
    if (typeof body.text !== 'string') return ''
    // Some models put special tokens such as "<|speaker:0|>" in the text. They break the voice commands.
    return body.text
      .replace(/<\|[^|>]*\|>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  }

  /**
   * POST /chat/completions with `stream: true`. Yields the text of the reply as it arrives.
   * The timeout counts the time without new data, not the time of the whole reply.
   */
  async *chatStream(
    model: string,
    messages: ChatMessage[],
    opts: { maxTokens?: number; signal?: AbortSignal } = {}
  ): AsyncGenerator<string> {
    const guard = new IdleGuard(this.timeoutMs)
    try {
      const res = await this.send(
        'chat',
        'POST',
        '/chat/completions',
        // Reasoning shares max_tokens with the answer, so keep it low and leave room (ADR 0016).
        {
          model,
          messages,
          max_tokens: opts.maxTokens ?? 2000,
          reasoning: { effort: 'low' },
          stream: true
        },
        opts.signal,
        undefined,
        guard
      )
      if (!res.body) throw new AppError('server', 'The model sent no data.', 'chat')
      let any = false
      const source = (async function* (): AsyncGenerator<Uint8Array> {
        for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
          guard.touch()
          yield chunk
        }
      })()
      try {
        for await (const payload of readSse(source)) {
          const delta = parseChatChunk(payload)
          if (!delta) continue
          if ('error' in delta) {
            throw this.fromBody('chat', delta.error.code, { error: delta.error })
          }
          any = true
          yield delta.text
        }
      } catch (e) {
        if (e instanceof AppError || opts.signal?.aborted) throw e
        if (guard.timedOut) throw new AppError('timeout', 'Timed out', 'chat')
        throw new AppError('network', (e as Error).message, 'chat')
      }
      if (!any) throw new AppError('server', 'The model returned an empty answer.', 'chat')
    } finally {
      guard.stop()
    }
  }

  /**
   * POST /chat/completions with no stream. Returns the whole reply and the usage that OpenRouter
   * reports. The agent uses it: it needs the usage for its token cap and cost cap.
   */
  async chat(
    model: string,
    messages: ChatMessage[],
    opts: { maxTokens?: number; signal?: AbortSignal } = {}
  ): Promise<ChatResult> {
    const res = await this.send(
      'chat',
      'POST',
      '/chat/completions',
      { model, messages, max_tokens: opts.maxTokens ?? 600, usage: { include: true } },
      opts.signal
    )
    const body = (await res.json().catch(() => ({}))) as {
      choices?: { message?: { content?: unknown } }[]
      usage?: {
        total_tokens?: unknown
        prompt_tokens?: unknown
        completion_tokens?: unknown
        cost?: unknown
        is_byok?: unknown
        cost_details?: { upstream_inference_cost?: unknown }
      }
    }
    const content = body.choices?.[0]?.message?.content
    if (typeof content !== 'string' || !content.trim()) {
      throw new AppError('server', 'The model returned an empty answer.', 'chat')
    }
    const u = body.usage ?? {}
    const n = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
    return {
      text: content,
      tokens: n(u.total_tokens) || n(u.prompt_tokens) + n(u.completion_tokens),
      costUsd: usageCost(u)
    }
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
      { model, input: text, ...(voice ? { voice } : {}), response_format: 'mp3' },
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
    keyOverride?: string,
    guard?: IdleGuard
  ): Promise<Response> {
    const key = keyOverride ?? this.opts.getKey()
    if (!key) throw new AppError('no-key', 'No API key', stage)
    const timeout = guard ? guard.signal : AbortSignal.timeout(this.timeoutMs)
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

/** A timeout that restarts on each `touch()`. It aborts when no data arrives for `ms`. */
class IdleGuard {
  private readonly ctl = new AbortController()
  private timer: ReturnType<typeof setTimeout> | undefined
  timedOut = false

  constructor(private readonly ms: number) {
    this.touch()
  }

  get signal(): AbortSignal {
    return this.ctl.signal
  }

  touch(): void {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      this.timedOut = true
      this.ctl.abort()
    }, this.ms)
  }

  stop(): void {
    clearTimeout(this.timer)
  }
}
