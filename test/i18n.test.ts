import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_LOCALE,
  LOCALES,
  getLocale,
  isLocale,
  resolveLocale,
  setLocale,
  t,
  tn
} from '../src/shared/i18n'
import { catalogProblems, type LocaleInfo } from '../src/shared/locales'
import { en } from '../src/shared/locales/en'
import { fil } from '../src/shared/locales/fil'
import { voiceLanguage } from '../src/shared/voice-language'
import { buildStepMessages, buildSystemPrompt } from '../src/main/prompt'
import { buildAgentMessages } from '../src/main/agent/prompt'
import { DEFAULT_SETTINGS, normalizeSettings } from '../src/shared/settings'
import { AppError, userMessage } from '../src/shared/errors'

/** A test language, so the layer is tested with more than one language. */
const xx: LocaleInfo = {
  code: 'xx',
  nativeName: 'Xx',
  modelName: 'Xxish',
  sttLanguage: 'xx',
  ttsVoice: 'xx_voice',
  catalog: {
    'tray.quit': 'QUIT-XX',
    'job.limit.steps': 'XX {max} steps',
    'jobs.steps.one': '{n} stepx',
    'jobs.steps.other': '{n} stepsx'
  }
}

afterEach(() => {
  delete LOCALES['xx']
  setLocale('en')
})

describe('t', () => {
  it('fills the markers', () => {
    expect(t('job.limit.steps', { max: 12 })).toBe('The job reached the limit of 12 steps.')
  })
  it('keeps a marker that has no value', () => {
    expect(t('job.limit.steps')).toBe('The job reached the limit of {max} steps.')
  })
  it('uses the catalog of the current locale, then English for a missing key', () => {
    LOCALES['xx'] = xx
    setLocale('xx')
    expect(t('tray.quit')).toBe('QUIT-XX')
    expect(t('job.limit.steps', { max: 3 })).toBe('XX 3 steps')
    expect(t('tray.stop')).toBe(en['tray.stop'])
  })
  it('falls back to English for an unknown locale', () => {
    setLocale('zz')
    expect(getLocale().code).toBe('en')
  })
})

describe('tn', () => {
  it('picks the plural form of the language', () => {
    expect(tn('jobs.steps', 1)).toBe('1 step')
    expect(tn('jobs.steps', 4)).toBe('4 steps')
    LOCALES['xx'] = xx
    setLocale('xx')
    expect(tn('jobs.steps', 1)).toBe('1 stepx')
  })
})

describe('resolveLocale', () => {
  it('takes a known setting, and the system language for "auto"', () => {
    expect(resolveLocale('en', 'fr-FR')).toBe('en')
    expect(resolveLocale('auto', 'en-US')).toBe('en')
    expect(resolveLocale('auto', 'en_GB')).toBe('en')
    expect(resolveLocale('auto', 'fr-FR')).toBe('en')
    LOCALES['xx'] = xx
    expect(resolveLocale('auto', 'xx-YY')).toBe('xx')
    expect(resolveLocale('junk', 'xx')).toBe('xx')
  })
  it('knows a locale code', () => {
    expect(isLocale('en')).toBe(true)
    expect(isLocale('toString')).toBe(false)
    expect(isLocale(3)).toBe(false)
  })
})

describe('the language setting', () => {
  it('is saved only when it is "auto" or a known locale', () => {
    expect(DEFAULT_SETTINGS.language).toBe('auto')
    expect(normalizeSettings({ language: 'en' }).language).toBe('en')
    expect(normalizeSettings({ language: 'zz' }).language).toBe('auto')
    expect(normalizeSettings({ language: 5 }).language).toBe('auto')
  })
  it('changes the texts of the error messages', () => {
    LOCALES['xx'] = { ...xx, catalog: { ...xx.catalog, 'error.network': 'NET-XX' } }
    setLocale('xx')
    expect(userMessage(new AppError('network', ''))).toBe('NET-XX')
  })
})

describe('the voice path', () => {
  it('English: no instruction, no STT hint for "auto", the voice of the user', () => {
    expect(voiceLanguage('auto', LOCALES['en']!, 'af_heart')).toEqual({ ttsVoice: 'af_heart' })
  })
  it('English chosen by hand sends the STT hint', () => {
    expect(voiceLanguage('en', LOCALES['en']!, 'af_heart').sttLanguage).toBe('en')
  })
  it('another language tells the model, hints the STT and uses the voice of the language', () => {
    const v = voiceLanguage('xx', xx, DEFAULT_SETTINGS.ttsVoice)
    expect(v).toEqual({ answerLanguage: 'Xxish', sttLanguage: 'xx', ttsVoice: 'xx_voice' })
  })
  it('keeps a voice that the user chose', () => {
    expect(voiceLanguage('xx', xx, 'my_voice').ttsVoice).toBe('my_voice')
  })
  it('the system prompt names the language only when one is set', () => {
    expect(buildSystemPrompt({})).not.toMatch(/Answer in /)
    expect(buildSystemPrompt({ language: 'Spanish' })).toMatch(/Answer in Spanish\./)
  })
  it('the walkthrough step and the agent follow the language, too', () => {
    const plan = { title: 'T', goals: ['a', 'b'] }
    const step = { plan, index: 0, said: [] }
    const sys = (m: { role: string; content: unknown }[]): string => String(m[0]!.content)
    expect(sys(buildStepMessages(step, [], { language: 'Spanish' }))).toMatch(/Answer in Spanish/)
    expect(sys(buildStepMessages(step, []))).not.toMatch(/Answer in/)
    const agent = { task: 'x', steps: [], screens: [], step: 1, maxSteps: 5 }
    expect(sys(buildAgentMessages({ ...agent, language: 'Spanish' }))).toMatch(/in Spanish/)
    expect(sys(buildAgentMessages(agent))).not.toMatch(/in Spanish/)
  })
})

describe('catalogs', () => {
  it('every registered language passes the checks', () => {
    for (const l of Object.values(LOCALES)) expect(catalogProblems(l.catalog), l.code).toEqual([])
  })
  it('finds a wrong key, a wrong placeholder and an empty text', () => {
    expect(
      catalogProblems({
        'nope.nothing': 'x',
        'job.limit.steps': 'no marker',
        'tray.quit': ' ',
        'jobs.steps.few': '{n} fx'
      })
    ).toEqual([
      'nope.nothing: not a key of English',
      'job.limit.steps: placeholders differ from English',
      'tray.quit: empty'
    ])
  })
})

describe('the Filipino catalog', () => {
  const markers = (text: string): string[] =>
    [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!).sort()
  const tags = (text: string): string[] => [...text.matchAll(/<\/?(\w+)>/g)].map((m) => m[1]!)

  it('is registered, with English as the default language', () => {
    expect(LOCALES['fil']?.catalog).toBe(fil)
    expect(DEFAULT_LOCALE).toBe('en')
  })
  it('has exactly the keys of English', () => {
    expect(Object.keys(fil).sort()).toEqual(Object.keys(en).sort())
  })
  it('keeps the markers and the tags of every English text', () => {
    for (const [key, source] of Object.entries(en)) {
      const text = (fil as Record<string, string>)[key]!
      expect(markers(text), `${key}: markers`).toEqual(markers(source))
      expect(tags(text), `${key}: tags`).toEqual(tags(source))
    }
  })
  it('has the extension messages of English', () => {
    const read = (code: string): Record<string, { message: string }> =>
      JSON.parse(readFileSync(`extension/_locales/${code}/messages.json`, 'utf8'))
    const english = read('en')
    const filipino = read('fil')
    expect(Object.keys(filipino).sort()).toEqual(Object.keys(english).sort())
    for (const [key, { message }] of Object.entries(english)) {
      expect(tags(filipino[key]!.message), key).toEqual(tags(message))
    }
  })
})

function files(dir: string, ext: string, out: string[] = []): string[] {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f)
    if (statSync(p).isDirectory()) files(p, ext, out)
    else if (p.endsWith(ext)) out.push(p)
  }
  return out
}

describe('use of the keys', () => {
  const keys = Object.keys(en)
  /** `data-find` holds one or more keys: the related words of a setting. */
  const findKeys = (html: string): string[] =>
    [...html.matchAll(/data-find="([^"]+)"/g)].flatMap((m) => m[1]!.split(' '))
  it('every data-i18n and data-find key of a page is in English', () => {
    for (const f of files('src/renderer', '.html')) {
      const html = readFileSync(f, 'utf8')
      for (const m of html.matchAll(/data-i18n(?:-[a-z-]+)?="([^"]+)"/g)) {
        expect(keys, `${f}: ${m[1]}`).toContain(m[1])
      }
      for (const k of findKeys(html)) expect(keys, `${f}: ${k}`).toContain(k)
    }
  })
  it('every key of English is used in the code or in a page', () => {
    const text = [...files('src', '.ts'), ...files('src', '.html')]
      .filter((f) => !f.includes('locales'))
      .map((f) => readFileSync(f, 'utf8'))
      .join('\n')
    const searched = new Set(findKeys(text))
    const unused = keys.filter((k) => {
      const base = k.replace(/\.(zero|one|two|few|many|other)$/, '')
      if (searched.has(k)) return false
      return !text.includes(`'${k}'`) && !text.includes(`"${k}"`) && !text.includes(`'${base}'`)
    })
    expect(unused).toEqual([])
  })
})

describe('the extension messages', () => {
  const messages = JSON.parse(
    readFileSync('extension/_locales/en/messages.json', 'utf8')
  ) as Record<string, { message: string }>
  it('has every key that the extension uses', () => {
    const used = new Set<string>()
    for (const f of ['extension/popup.html', 'extension/popup.js', 'extension/background.js']) {
      const s = readFileSync(f, 'utf8')
      for (const m of s.matchAll(/data-i18n(?:-html|-aria-label)?="(\w+)"/g)) used.add(m[1]!)
      for (const m of s.matchAll(/\b(?:t|i18n)\('(\w+)'\)/g)) used.add(m[1]!)
      for (const m of s.matchAll(/error: '(err\w+)'/g)) used.add(m[1]!)
    }
    const manifest = readFileSync('extension/manifest.json', 'utf8')
    for (const m of manifest.matchAll(/__MSG_(\w+)__/g)) used.add(m[1]!)
    for (const k of used) expect(messages[k], k).toBeDefined()
    for (const k of Object.keys(messages)) expect(used.has(k), `unused ${k}`).toBe(true)
  })
})
