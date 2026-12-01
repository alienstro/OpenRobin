import { afterEach, describe, expect, it, vi } from 'vitest'

const write = vi.fn(async () => undefined)
vi.mock('electron', () => ({
  app: { getPath: () => '/tmp/openrobin-test', getLocale: () => 'en' }
}))
vi.mock('node:fs/promises', () => ({
  readFile: vi.fn(async () => '{}'),
  mkdir: vi.fn(async () => undefined),
  writeFile: (...a: unknown[]) => (write as (...x: unknown[]) => Promise<void>)(...a)
}))
vi.mock('../src/main/log', () => ({ log: () => undefined }))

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
