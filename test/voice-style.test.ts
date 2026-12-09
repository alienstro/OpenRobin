import { afterEach, describe, expect, it, vi } from 'vitest'
import { pickVoice } from '../src/shared/voice-language'
import { normalizeSettings } from '../src/shared/settings'
import { listVoices } from '../src/main/models'
import { OpenRouterClient } from '../src/main/openrouter'

// Fish Audio takes a free-form voice and the catalog lists none for it.
describe('voice style for a model with no voice list', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('picks a voice from the new list, the default voice first', () => {
    expect(pickVoice(['a', 'b'], [], 'b')).toBe('b')
    expect(pickVoice(['a', 'af_heart'], [], 'george')).toBe('af_heart')
    expect(pickVoice(['george', 'sarah'], [], '')).toBe('george')
  })

  it('clears a catalog voice when the new model lists none, keeps a typed one', () => {
    expect(pickVoice([], [], 'af_heart')).toBe('')
    expect(pickVoice([], ['george'], 'george')).toBe('')
    expect(pickVoice([], ['george'], 'my-fish-voice-id')).toBe('my-fish-voice-id')
  })

  it('keeps the voice when the list cannot load', () => {
    expect(pickVoice(null, ['af_heart'], 'af_heart')).toBe('af_heart')
  })

  it('stores an empty voice as the model default, a missing voice as af_heart', () => {
    expect(normalizeSettings({ ttsVoice: '' }).ttsVoice).toBe('')
    expect(normalizeSettings({}).ttsVoice).toBe('af_heart')
  })

  it('reads a 404 voice catalog as no voices, and still throws offline', async () => {
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 404 }))
    expect(await listVoices('fish-audio/s3-pro:free')).toEqual([])
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('offline')
    })
    await expect(listVoices('x/y')).rejects.toThrow()
  })

  it('leaves voice out of the speech request when it is empty', async () => {
    const f = vi.fn(
      async () => new Response(new Uint8Array([1]), { headers: { 'content-type': 'audio/mpeg' } })
    )
    const c = new OpenRouterClient({
      getKey: () => 'k',
      fetch: f as typeof fetch,
      baseUrl: 'http://x'
    })
    await c.speak('fish-audio/s3-pro:free', '', 'hi')
    const body = JSON.parse((f.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)
    expect('voice' in body).toBe(false)
  })
})
