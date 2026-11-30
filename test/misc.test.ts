import { describe, expect, it } from 'vitest'
import { encodeWav, peakLevel } from '../src/shared/wav'
import { DEFAULT_SETTINGS, normalizeSettings } from '../src/shared/settings'
import { buildMessages } from '../src/main/prompt'

describe('wav', () => {
  it('writes a valid 16 kHz mono 16-bit header', () => {
    const wav = encodeWav([new Float32Array([0, 0.5, -0.5, 1])], 16000)
    const v = new DataView(wav.buffer)
    expect(String.fromCharCode(...wav.slice(0, 4))).toBe('RIFF')
    expect(String.fromCharCode(...wav.slice(8, 12))).toBe('WAVE')
    expect(v.getUint32(24, true)).toBe(16000)
    expect(v.getUint16(22, true)).toBe(1)
    expect(v.getUint32(40, true)).toBe(8)
    expect(wav.length).toBe(44 + 8)
    expect(v.getInt16(46, true)).toBe(16383)
    expect(v.getInt16(50, true)).toBe(0x7fff)
  })
  it('measures the peak', () => {
    expect(peakLevel([new Float32Array([0.1, -0.4]), new Float32Array([0.2])])).toBeCloseTo(0.4)
    expect(peakLevel([])).toBe(0)
  })
})

describe('settings', () => {
  it('falls back to defaults for junk', () => {
    expect(normalizeSettings(null)).toEqual(DEFAULT_SETTINGS)
    expect(normalizeSettings({ chatModel: 5, followCursor: 'yes' })).toEqual(DEFAULT_SETTINGS)
  })
  it('keeps valid values and drops unknown keys', () => {
    const s = normalizeSettings({ chatModel: ' a/b ', showCaptions: false, evil: 1 })
    expect(s.chatModel).toBe('a/b')
    expect(s.showCaptions).toBe(false)
    expect('evil' in s).toBe(false)
  })
  it('accepts only known typed triggers', () => {
    expect(normalizeSettings({ typedTrigger: 'double-alt' }).typedTrigger).toBe('double-alt')
    expect(normalizeSettings({ typedTrigger: 'off' }).typedTrigger).toBe('off')
    expect(normalizeSettings({ typedTrigger: 'double-meta' }).typedTrigger).toBe('double-ctrl')
    expect(normalizeSettings({ showSuggestions: false }).showSuggestions).toBe(false)
  })
})

describe('buildMessages', () => {
  const shot = (index: number, w: number, h: number) => ({
    index,
    displayId: index * 10,
    dataUrl: `data:image/jpeg;base64,S${index}`,
    sent: { width: w, height: h },
    display: { width: w, height: h }
  })
  type Part = { type: string; text?: string; image_url?: { url: string } }

  it('states the image size and includes history as text only', () => {
    const m = buildMessages(
      'where is save',
      [shot(1, 1568, 980)],
      [{ user: 'hi', assistant: 'hello' }]
    )
    expect(m[0]?.role).toBe('system')
    expect(m).toHaveLength(4)
    const last = m[3]!.content as Part[]
    expect(last[0]?.text).toContain('1568x980')
    expect(last[0]?.text).toContain('where is save')
    expect(last[1]?.type).toBe('image_url')
  })

  it('puts a caption before each image when there are several screens', () => {
    const m = buildMessages(
      'what is on the other one',
      [shot(1, 1568, 980), shot(2, 1568, 882)],
      []
    )
    const last = m[1]!.content as Part[]
    expect(last.map((p) => p.type)).toEqual(['text', 'text', 'image_url', 'text', 'image_url'])
    expect(last[0]?.text).toContain('2 screens')
    expect(last[1]?.text).toBe('screen1 (mouse pointer): 1568x980 pixels')
    expect(last[3]?.text).toBe('screen2: 1568x882 pixels')
    expect(last[4]?.image_url?.url).toBe('data:image/jpeg;base64,S2')
  })

  it('documents every tag in the system prompt', () => {
    const system = buildMessages('x', [shot(1, 10, 10)], [])[0]!.content as string
    for (const tag of ['POINT', 'RING', 'BOX', 'ARROW', 'LINE', 'SUGGEST', 'screenN']) {
      expect(system).toContain(tag)
    }
  })
})

import { filterModels, suggestions, FALLBACK_MODELS } from '../src/shared/models'

describe('model pickers', () => {
  const live = [
    ...FALLBACK_MODELS.chat,
    { id: 'meta/llama-4', name: 'Meta: Llama 4' },
    { id: 'google/gemini-3-pro', name: 'Google: Gemini 3 Pro' }
  ]
  it('filters by id, name and provider, at most 5', () => {
    expect(filterModels('claude opus', live).map((m) => m.id)).toEqual([
      'anthropic/claude-opus-5.5'
    ])
    expect(filterModels('GOOGLE', live)[0]?.id).toBe('google/gemini-3-pro')
    expect(filterModels('anthropic', live)).toHaveLength(4)
    expect(filterModels('', live)).toHaveLength(5)
    expect(filterModels('zzz', live)).toEqual([])
  })
  it('suggests the recommended first, restricted to the live catalog', () => {
    expect(suggestions('chat', live)[0]?.id).toBe('anthropic/claude-sonnet-5.5')
    expect(suggestions('stt', null)).toHaveLength(5)
    const odd = [{ id: 'x/y', name: 'X' }]
    expect(suggestions('tts', odd)).toEqual(odd)
  })
})
