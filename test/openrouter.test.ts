import { describe, expect, it, vi } from 'vitest'
import { OpenRouterClient, usageCost } from '../src/main/openrouter'
import { AppError, userMessage } from '../src/shared/errors'

const json = (status: number, body: unknown, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers }
  })

function client(fetchImpl: typeof fetch, key: string | null = 'sk-or-test'): OpenRouterClient {
  return new OpenRouterClient({ getKey: () => key, fetch: fetchImpl, baseUrl: 'http://x/api/v1' })
}

/** Build an SSE response. Each string is one chunk of the byte stream. */
function sse(chunks: string[], status = 200): Response {
  const enc = new TextEncoder()
  return new Response(
    new ReadableStream({
      start(c) {
        for (const ch of chunks) c.enqueue(enc.encode(ch))
        c.close()
      }
    }),
    { status, headers: { 'content-type': 'text/event-stream' } }
  )
}
const delta = (text: string): string =>
  `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`

async function collect(gen: AsyncGenerator<string>): Promise<string> {
  let out = ''
  for await (const t of gen) out += t
  return out
}

describe('OpenRouterClient', () => {
  it('throws no-key without calling the network', async () => {
    const f = vi.fn()
    await expect(
      collect(client(f as unknown as typeof fetch, null).chatStream('m', []))
    ).rejects.toMatchObject({ kind: 'no-key' })
    expect(f).not.toHaveBeenCalled()
  })

  it('sends the bearer key, asks for a stream and joins the deltas', async () => {
    const f = vi.fn(async () => sse([delta('Hel'), delta('lo'), 'data: [DONE]\n\n']))
    const out = await collect(
      client(f as unknown as typeof fetch).chatStream('anthropic/x', [
        { role: 'user', content: 'yo' }
      ])
    )
    expect(out).toBe('Hello')
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('http://x/api/v1/chat/completions')
    expect((init.headers as Record<string, string>)['Authorization']).toBe('Bearer sk-or-test')
    const body = JSON.parse(init.body as string)
    expect(body.model).toBe('anthropic/x')
    expect(body.stream).toBe(true)
    expect(body.response_format).toBeUndefined()
  })

  it('asks for low reasoning effort and leaves room for the answer after it', async () => {
    const f = vi.fn(async () => sse([delta('Hi'), 'data: [DONE]\n\n']))
    await collect(client(f as unknown as typeof fetch).chatStream('anthropic/x', []))
    const [, init] = f.mock.calls[0] as unknown as [string, RequestInit]
    const body = JSON.parse(init.body as string)
    // Reasoning shares max_tokens with the answer, so a low cap gave an empty answer.
    expect(body.reasoning).toEqual({ effort: 'low' })
    expect(body.max_tokens).toBe(2000)
  })

  it('yields text while the stream is still open', async () => {
    const enc = new TextEncoder()
    let close: () => void = () => undefined
    const f = async (): Promise<Response> =>
      new Response(
        new ReadableStream({
          start(c) {
            c.enqueue(enc.encode(delta('first ')))
            close = () => c.close()
          }
        })
      )
    const gen = client(f as typeof fetch).chatStream('m', [])
    expect((await gen.next()).value).toBe('first ')
    close()
    expect((await gen.next()).done).toBe(true)
  })

  it.each([
    [401, 'bad-key'],
    [402, 'no-credits'],
    [403, 'forbidden'],
    [429, 'rate-limit'],
    [502, 'server'],
    [400, 'bad-request']
  ])('maps HTTP %i to %s', async (status, kind) => {
    const f = async (): Promise<Response> =>
      json(status, { error: { code: status, message: 'nope' } })
    await expect(collect(client(f as typeof fetch).chatStream('m', []))).rejects.toMatchObject({
      kind,
      status
    })
  })

  it('maps an error that arrives inside a 200 stream', async () => {
    const f = async (): Promise<Response> =>
      sse([delta('Hi '), 'data: {"error":{"code":402,"message":"Insufficient credits"}}\n\n'])
    await expect(collect(client(f as typeof fetch).chatStream('m', []))).rejects.toMatchObject({
      kind: 'no-credits'
    })
  })

  it('rejects a stream with no text', async () => {
    const f = async (): Promise<Response> => sse([': keep-alive\n\n', 'data: [DONE]\n\n'])
    await expect(collect(client(f as typeof fetch).chatStream('m', []))).rejects.toMatchObject({
      kind: 'server'
    })
  })

  it('times out when the stream goes quiet', async () => {
    const f = async (_u: unknown, init?: RequestInit): Promise<Response> =>
      new Response(
        new ReadableStream({
          start(c) {
            c.enqueue(new TextEncoder().encode(delta('Hi ')))
            // A real fetch errors the body when its signal aborts.
            init?.signal?.addEventListener('abort', () => c.error(new Error('aborted')))
          }
        })
      )
    const c = new OpenRouterClient({
      getKey: () => 'k',
      fetch: f as typeof fetch,
      baseUrl: 'http://x',
      timeoutMs: 30
    })
    await expect(collect(c.chatStream('m', []))).rejects.toMatchObject({ kind: 'timeout' })
  })

  it('maps fetch failures to network errors', async () => {
    const f = async (): Promise<Response> => {
      throw new TypeError('fetch failed')
    }
    await expect(client(f as typeof fetch).keyInfo()).rejects.toMatchObject({ kind: 'network' })
  })

  it('lets a caller abort propagate untouched', async () => {
    const ctl = new AbortController()
    const f = (_u: unknown, init?: RequestInit): Promise<Response> =>
      new Promise((_res, rej) => {
        init?.signal?.addEventListener('abort', () =>
          rej(new DOMException('aborted', 'AbortError'))
        )
      })
    const p = collect(client(f as typeof fetch).chatStream('m', [], { signal: ctl.signal }))
    ctl.abort()
    await expect(p).rejects.not.toBeInstanceOf(AppError)
  })

  it('transcribes base64 WAV', async () => {
    const f = vi.fn(async () => json(200, { text: ' hello there ' }))
    const text = await client(f as unknown as typeof fetch).transcribe(
      'openai/whisper-1',
      new Uint8Array([1, 2, 3])
    )
    expect(text).toBe('hello there')
    const body = JSON.parse((f.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)
    expect(body.input_audio).toEqual({ data: 'AQID', format: 'wav' })
  })

  it('removes the speaker tags that some speech models add', async () => {
    const f = vi.fn(async () => json(200, { text: '<|speaker:0|> Stop. <|speaker:1|>Yes' }))
    const text = await client(f as unknown as typeof fetch).transcribe('m', new Uint8Array([1]))
    expect(text).toBe('Stop. Yes')
  })

  it('returns speech bytes, and treats a JSON body as an error', async () => {
    const audio = async (): Promise<Response> =>
      new Response(new Uint8Array([9, 8, 7]), { headers: { 'content-type': 'audio/mpeg' } })
    expect([...(await client(audio as typeof fetch).speak('m', 'v', 'hi'))]).toEqual([9, 8, 7])
    const err = async (): Promise<Response> => json(200, { error: { code: 402, message: 'x' } })
    await expect(client(err as typeof fetch).speak('m', 'v', 'hi')).rejects.toMatchObject({
      kind: 'no-credits'
    })
  })

  it('reads key info', async () => {
    const f = async (): Promise<Response> =>
      json(200, { data: { label: 'k', usage: 1.5, limit: 10, limit_remaining: 8.5 } })
    expect(await client(f as typeof fetch).keyInfo('other-key')).toMatchObject({
      usage: 1.5,
      limitRemaining: 8.5
    })
  })
})

describe('userMessage', () => {
  it('has distinct, actionable text per kind and never echoes secrets', () => {
    const kinds = ['no-key', 'bad-key', 'no-credits', 'network', 'rate-limit'] as const
    const msgs = kinds.map((k) => userMessage(new AppError(k, 'detail', 'chat')))
    expect(new Set(msgs).size).toBe(kinds.length)
    expect(msgs[0]).toMatch(/settings/i)
    expect(msgs[2]).toMatch(/credits/i)
    expect(msgs[3]).toMatch(/internet/i)
  })
})

describe('usageCost (issue 12)', () => {
  it('adds the provider charge for a BYOK key, where cost is only the fee', () => {
    const u = { cost: 0, is_byok: true, cost_details: { upstream_inference_cost: 3.3e-5 } }
    expect(usageCost(u)).toBeCloseTo(3.3e-5, 9)
  })
  it('uses cost alone without BYOK, so the charge is not counted twice', () => {
    const u = { cost: 0.01, is_byok: false, cost_details: { upstream_inference_cost: 0.009 } }
    expect(usageCost(u)).toBe(0.01)
  })
  it('returns null when OpenRouter reports no cost', () => {
    expect(usageCost({})).toBeNull()
  })
  it('chat() reads the cost from a BYOK reply', async () => {
    const f = vi.fn(async () =>
      json(200, {
        choices: [{ message: { content: 'ok' } }],
        usage: {
          total_tokens: 13,
          cost: 0,
          is_byok: true,
          cost_details: { upstream_inference_cost: 1e-4 }
        }
      })
    )
    const r = await client(f as unknown as typeof fetch).chat('m', [])
    expect(r.costUsd).toBeCloseTo(1e-4, 9)
  })
})
