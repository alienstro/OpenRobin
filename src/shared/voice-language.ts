import { DEFAULT_SETTINGS } from './settings'
import { DEFAULT_LOCALE, type LocaleInfo } from './locales'

export interface VoiceLanguage {
  /** The language that the model must answer in, or undefined for the default (English). */
  answerLanguage?: string
  /** The `language` hint for the speech-to-text model. Only an explicit choice sets it. */
  sttLanguage?: string
  /** The voice for the speech model. */
  ttsVoice: string
}

/**
 * How the language setting changes the voice path (see docs/adr/0004).
 * The user's own voice choice always wins over the voice of the language.
 */
export function voiceLanguage(
  languageSetting: string,
  locale: LocaleInfo,
  userVoice: string
): VoiceLanguage {
  const useLocaleVoice = userVoice === DEFAULT_SETTINGS.ttsVoice && !!locale.ttsVoice
  return {
    ...(locale.code !== DEFAULT_LOCALE ? { answerLanguage: locale.modelName } : {}),
    ...(languageSetting !== 'auto' ? { sttLanguage: locale.sttLanguage } : {}),
    ttsVoice: useLocaleVoice ? (locale.ttsVoice as string) : userVoice
  }
}

/**
 * The voice after the speech model changes; `voices` is null when the list cannot load.
 * An empty voice means the model default (see docs/adr/0009).
 */
export function pickVoice(voices: string[] | null, prev: string[], current: string): string {
  if (voices === null) return current
  if (voices.length === 0) {
    const fromCatalog = current === DEFAULT_SETTINGS.ttsVoice || prev.includes(current)
    return fromCatalog ? '' : current
  }
  if (voices.includes(current)) return current
  return voices.includes(DEFAULT_SETTINGS.ttsVoice) ? DEFAULT_SETTINGS.ttsVoice : (voices[0] ?? '')
}
