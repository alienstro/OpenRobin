import { en, type MessageKey } from './en'
import { fil } from './fil'

/** One language of the app. See docs/translating.md for how to add one. */
export interface LocaleInfo {
  /** BCP-47 code, for example "en" or "pt-BR". */
  code: string
  /** The name of the language in that language, for the Settings list. */
  nativeName: string
  /** The name of the language in English. The app tells the model to answer in it. */
  modelName: string
  /** The ISO 639-1 code for the speech-to-text model (OpenRouter `language`). */
  sttLanguage: string
  /** A voice for the default speech model, when the default voice does not speak this language. */
  ttsVoice?: string
  /** True when the default speech model has no voice for this language. Settings shows a note. */
  voiceLimited?: boolean
  /** The texts. A missing key uses the English text. */
  catalog: Partial<Record<MessageKey, string>>
}

export const DEFAULT_LOCALE = 'en'

/** Add a language here, one line each. */
export const LOCALES: Record<string, LocaleInfo> = {
  en: {
    code: 'en',
    nativeName: 'English',
    modelName: 'English',
    sttLanguage: 'en',
    catalog: en
  },
  fil: {
    code: 'fil',
    nativeName: 'Filipino',
    modelName: 'Filipino',
    // ISO 639-1 has no code for Filipino. "tl" (Tagalog) is the code that speech models accept.
    sttLanguage: 'tl',
    // Kokoro has no Filipino voice: it reads the text with an English accent.
    voiceLimited: true,
    catalog: fil
  }
}

const PLACEHOLDER = /\{(\w+)\}/g
const placeholders = (text: string): string[] =>
  [...text.matchAll(PLACEHOLDER)].map((m) => m[1]!).sort()

/**
 * Problems of one catalog against English: a key that English lacks, a missing or extra
 * {placeholder}, and an empty text. An empty list means that the catalog is good.
 */
export function catalogProblems(catalog: Partial<Record<string, string>>): string[] {
  const out: string[] = []
  const english = en as Record<string, string>
  for (const [key, text] of Object.entries(catalog)) {
    const source = english[key]
    if (source === undefined) {
      // A plural form that English has no use for ("few", "many") is allowed.
      const m = /^(.*)\.(zero|one|two|few|many|other)$/.exec(key)
      if (!m || english[`${m[1]}.other`] === undefined) out.push(`${key}: not a key of English`)
      continue
    }
    if (!text?.trim()) out.push(`${key}: empty`)
    else if (placeholders(source).join() !== placeholders(text).join()) {
      out.push(`${key}: placeholders differ from English`)
    }
  }
  return out
}
