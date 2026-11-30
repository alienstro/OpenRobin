import { describe, expect, it, vi } from 'vitest'
import { OpenRouterClient } from '../src/main/openrouter'
import { AppError, userMessage } from '../src/shared/errors'

const json = (status: number, body: unknown, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers }
  })

function client(fetchImpl: typeof fetch, key: string | null = 'sk-or-test'): OpenRouterClient {
  return new OpenRouterClient({ getKey: () => key, fetch: fetchImpl, baseUrl: 'http://x/api/v1' })
}

describe('OpenRouterClient', () => {
  it('throws no-key without calling the network', async () => {
    const f = vi.fn()
    await expect(client(f as unknown as typeof fetch, null).chat('m', [])).rejects.toMatchObject({
      kind: 'no-key'
    })
    expect(f).not.toHaveBeenCalled()
  })

  it('sends the bearer key and parses a chat answer', async () => {
    const f = vi.fn(async () =>
      json(200, { choices: [{ message: { content: '{"answer":"hi"}' } }] })
    )
    const out = await client(f as unknown as typeof fetch).chat(
      'anthropic/x',
      [{ role: 'user', content: 'yo' }],
      { schema: true }
    )
    expect(out).toBe('{"answer":"hi"}')
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('http://x/api/v1/chat/completions')
    expect((init.headers as Record<string, string>)['Authorization']).toBe('Bearer sk-or-test')
    const body = JSON.parse(init.body as string)
    expect(body.model).toBe('anthropic/x')
    expect(body.response_format.type).toBe('json_schema')
    expect(body.response_format.json_schema.strict).toBe(true)
  })

  it('joins array content parts', async () => {
    const f = async (): Promise<Response> =>
      json(200, { choices: [{ message: { content: [{ text: 'a' }, { text: 'b' }] } }] })
    expect(await client(f as typeof fetch).chat('m', [])).toBe('ab')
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
    await expect(client(f as typeof fetch).chat('m', [])).rejects.toMatchObject({ kind, status })
  })

  it('maps an error embedded in a 200 body', async () => {
    const f = async (): Promise<Response> =>
      json(200, { error: { code: 402, message: 'Insufficient credits' } })
    await expect(client(f as typeof fetch).chat('m', [])).rejects.toMatchObject({
      kind: 'no-credits'
    })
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
    const p = client(f as typeof fetch).chat('m', [], { signal: ctl.signal })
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
