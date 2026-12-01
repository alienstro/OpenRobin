/**
 * Server-sent events reader for the streamed chat reply.
 * It yields the `data:` payload of each event. It stops at `[DONE]`.
 */
import { t } from './i18n'

/** Read events from a byte stream. A line can be split across two chunks. */
export async function* readSse(body: AsyncIterable<Uint8Array>): AsyncGenerator<string> {
  const decoder = new TextDecoder()
  let buf = ''
  let data: string[] = []
  const flush = (): string | null => {
    if (data.length === 0) return null
    const payload = data.join('\n')
    data = []
    return payload
  }
  // Handle one complete line. Returns 'done' at the end marker, or a payload to yield.
  const line = (raw: string): string | null | 'done' => {
    if (raw === '') {
      const payload = flush()
      return payload === '[DONE]' ? 'done' : payload
    }
    // A line that starts with a colon is a comment. OpenRouter sends these as keep-alive.
    if (raw.startsWith(':')) return null
    if (raw.startsWith('data:')) data.push(raw.slice(5).replace(/^ /, ''))
    return null
  }
  for await (const chunk of body) {
    buf += decoder.decode(chunk, { stream: true })
    let nl: number
    while ((nl = buf.indexOf('\n')) >= 0) {
      const raw = buf.slice(0, nl).replace(/\r$/, '')
      buf = buf.slice(nl + 1)
      const r = line(raw)
      if (r === 'done') return
      if (r !== null) yield r
    }
  }
  buf += decoder.decode()
  if (buf) {
    const r = line(buf.replace(/\r$/, ''))
    if (r === 'done') return
    if (r !== null) yield r
  }
  const last = flush()
  if (last !== null && last !== '[DONE]') yield last
}

interface StreamChunk {
  error?: { code?: number | string; message?: string }
  choices?: Array<{
    delta?: { content?: string | null }
    error?: { code?: number | string; message?: string }
  }>
}

export type StreamDelta = { text: string } | { error: { code: number; message: string } }

/** Read one `data:` payload of a chat stream. Returns null when it has no text. */
export function parseChatChunk(payload: string): StreamDelta | null {
  let json: StreamChunk
  try {
    json = JSON.parse(payload) as StreamChunk
  } catch {
    return null
  }
  // An error can arrive inside a 200 stream.
  const err = json.error ?? json.choices?.[0]?.error
  if (err) {
    return {
      error: {
        code: typeof err.code === 'number' ? err.code : 500,
        message: err.message ?? t('stream.failed')
      }
    }
  }
  const text = json.choices?.[0]?.delta?.content
  return typeof text === 'string' && text ? { text } : null
}
