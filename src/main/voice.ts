import { getLocale } from '../shared/i18n'
import { voiceLanguage, type VoiceLanguage } from '../shared/voice-language'
import { getSettings } from './settings-store'

/** The language setting applied to the voice path: the answer language, the STT hint, the voice. */
export const voice = (): VoiceLanguage =>
  voiceLanguage(getSettings().language, getLocale(), getSettings().ttsVoice)
