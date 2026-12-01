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
