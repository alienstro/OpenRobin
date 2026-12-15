import { afterEach, describe, expect, it, vi } from 'vitest'

const write = vi.fn(async () => undefined)
const read = vi.fn(async () => '{}')
const logged: string[] = []
vi.mock('electron', () => ({
  app: { getPath: () => '/tmp/openrobin-test', getLocale: () => 'en' }
}))
vi.mock('node:fs/promises', () => ({
  readFile: () => read(),
  mkdir: vi.fn(async () => undefined),
  writeFile: (...a: unknown[]) => (write as (...x: unknown[]) => Promise<void>)(...a)
}))
vi.mock('../src/main/log', () => ({ log: (...a: unknown[]) => logged.push(a.join(' ')) }))

const { LOCALES, setLocale } = await import('../src/shared/i18n')
const { loadSettings, saveSettings, getSettings, onLanguageChange } =
  await import('../src/main/settings-store')

afterEach(() => {
  delete LOCALES['xx']
  setLocale('en')
})

describe('saveSettings', () => {
  it('changes the language only after the file is written', async () => {
    LOCALES['xx'] = {
      code: 'xx',
      nativeName: 'Xx',
      modelName: 'Xxish',
      sttLanguage: 'xx',
      ttsVoice: 'xx_voice',
      catalog: {}
    }
    await loadSettings()
    const changed = vi.fn()
    onLanguageChange(changed)
    write.mockRejectedValueOnce(new Error('disk full'))
    await expect(saveSettings({ ...getSettings(), language: 'xx' })).rejects.toThrow('disk full')
    expect(changed).not.toHaveBeenCalled()
    expect(getSettings().language).not.toBe('xx')
    await saveSettings({ ...getSettings(), language: 'xx' })
    expect(changed).toHaveBeenCalledOnce()
  })
})

// Issue #60: an invalid stored chord falls back to the default, with a log line.
describe('loadSettings with an invalid chord', () => {
  it('uses the default keys and writes a log line', async () => {
    read.mockResolvedValueOnce(
      JSON.stringify({ pttKeys: ['K'], askKeys: ['Control', 'Shift', 'A'] })
    )
    logged.length = 0
    const s = await loadSettings()
    expect(s.pttKeys).toEqual([])
    expect(s.askKeys).toEqual(['Control', 'Shift', 'A'])
    expect(logged.some((l) => l.includes('pttKeys'))).toBe(true)
    expect(logged.some((l) => l.includes('askKeys'))).toBe(false)
  })
})
