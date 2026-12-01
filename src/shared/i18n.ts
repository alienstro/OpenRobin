import { LOCALES, DEFAULT_LOCALE, type LocaleInfo } from './locales'
import type { MessageKey } from './locales/en'

export type { MessageKey } from './locales/en'
export { LOCALES, DEFAULT_LOCALE } from './locales'

/** The language setting: a locale code, or "auto" to follow the system. */
export type LanguageSetting = 'auto' | string

export const isLocale = (code: unknown): code is string =>
  typeof code === 'string' && Object.hasOwn(LOCALES, code)

/**
 * The locale for a setting. "auto" takes the system locale ("pt-BR" matches "pt"),
 * and falls back to English when the app has no catalog for it.
 */
export function resolveLocale(setting: unknown, systemLocale: string): string {
  if (isLocale(setting)) return setting
  const full = systemLocale.toLowerCase().replace('_', '-')
  const exact = Object.keys(LOCALES).find((c) => c.toLowerCase() === full)
  if (exact) return exact
  const base = Object.keys(LOCALES).find((c) => c.toLowerCase() === full.split('-')[0])
  return base ?? DEFAULT_LOCALE
}

/** A key group with `.one`, `.other` forms: its base name. */
export type PluralBase = MessageKey extends infer K
  ? K extends `${infer B}.other`
    ? B
    : never
  : never

export type MessageParams = Record<string, string | number>

let current: LocaleInfo = LOCALES[DEFAULT_LOCALE]!

/** Set the locale of this process. The main process and each window call it once at start. */
export function setLocale(code: string): void {
  current = LOCALES[isLocale(code) ? code : DEFAULT_LOCALE]!
}

export const getLocale = (): LocaleInfo => current

/** Fill {name} markers. A marker with no value stays in the text, so the gap is easy to see. */
function fill(text: string, params?: MessageParams): string {
  if (!params) return text
  return text.replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m))
}

/** The text for a key in the current locale. A key that the locale lacks uses English. */
export function t(key: MessageKey, params?: MessageParams): string {
  const text = current.catalog[key] ?? LOCALES[DEFAULT_LOCALE]!.catalog[key] ?? key
  return fill(text, params)
}

/**
 * A text that depends on a count. The catalog holds `key.one` and `key.other` (and `key.few`,
 * `key.many`, `key.zero`, `key.two` for the languages that need them). The marker {n} holds the count.
 */
export function tn(base: PluralBase, n: number, params?: MessageParams): string {
  const cat = current.catalog as Record<string, string | undefined>
  const en = LOCALES[DEFAULT_LOCALE]!.catalog as Record<string, string | undefined>
  const rule = new Intl.PluralRules(current.code).select(n)
  const text =
    cat[`${base}.${rule}`] ?? cat[`${base}.other`] ?? en[`${base}.${rule}`] ?? en[`${base}.other`]
  return fill(text ?? base, { ...params, n })
}
