import { describe, expect, it } from 'vitest'
import { parseChatChunk, readSse } from '../src/shared/sse'

async function* bytes(chunks: string[]): AsyncGenerator<Uint8Array> {
  const enc = new TextEncoder()
  for (const c of chunks) yield enc.encode(c)
}
async function all(chunks: string[]): Promise<string[]> {
  const out: string[] = []
  for await (const p of readSse(bytes(chunks))) out.push(p)
  return out
}

describe('readSse', () => {
  it('yields each data payload', async () => {
    expect(await all(['data: a\n\ndata: b\n\n'])).toEqual(['a', 'b'])
  })

  it('joins a line that a chunk splits', async () => {
    expect(await all(['dat', 'a: {"x":', '1}\n', '\ndata: b', '\n\n'])).toEqual(['{"x":1}', 'b'])
  })

  it('handles CRLF line ends', async () => {
    expect(await all(['data: a\r\n\r\ndata: b\r\n\r\n'])).toEqual(['a', 'b'])
  })

  it('skips comment lines', async () => {
    expect(await all([': OPENROUTER PROCESSING\n\ndata: a\n\n'])).toEqual(['a'])
  })

  it('stops at [DONE]', async () => {
    expect(await all(['data: a\n\ndata: [DONE]\n\ndata: late\n\n'])).toEqual(['a'])
  })

  it('does not break a multi-byte character that a chunk splits', async () => {
    const enc = new TextEncoder().encode('data: héllo\n\n')
    const cut = 8 // inside "é"
    const out: string[] = []
    async function* two(): AsyncGenerator<Uint8Array> {
      yield enc.slice(0, cut)
      yield enc.slice(cut)
    }
    for await (const p of readSse(two())) out.push(p)
    expect(out).toEqual(['héllo'])
  })

  it('yields the last event when the stream has no final blank line', async () => {
    expect(await all(['data: a\n\ndata: b\n'])).toEqual(['a', 'b'])
  })
})

describe('parseChatChunk', () => {
  it('reads the delta text', () => {
    expect(parseChatChunk('{"choices":[{"delta":{"content":"Hi"}}]}')).toEqual({ text: 'Hi' })
  })

  it('ignores a chunk without text', () => {
    expect(parseChatChunk('{"choices":[{"delta":{"role":"assistant"}}]}')).toBeNull()
    expect(parseChatChunk('{"choices":[{"delta":{"content":""}}]}')).toBeNull()
    expect(parseChatChunk('not json')).toBeNull()
  })

  it('reads an error object', () => {
    expect(parseChatChunk('{"error":{"code":402,"message":"No credits"}}')).toEqual({
      error: { code: 402, message: 'No credits' }
    })
    expect(parseChatChunk('{"choices":[{"error":{"message":"bad"}}]}')).toEqual({
      error: { code: 500, message: 'bad' }
    })
  })
})
