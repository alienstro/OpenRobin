/**
 * The browser extension: what a page snapshot holds, the messages between the app and the
 * extension, and the rules about them. No Electron imports, so the unit tests can run it.
 * Everything that comes from a page or from the extension is untrusted data. Design:
 * docs/browser-extension.md.
 */
import { oneLine } from './mcp'

export const MAX_PAGE_TEXT = 6000
export const MAX_ELEMENTS = 80
export const MAX_LABEL = 80
export const MAX_VALUE = 100
export const MAX_URL = 500
export const MAX_REF = 999

export type ElementRole = 'link' | 'button' | 'field' | 'select' | 'checkbox' | 'other'
const ROLES: readonly ElementRole[] = ['link', 'button', 'field', 'select', 'checkbox', 'other']

export interface PageElement {
  /** The number that the model uses in an action. It is valid for one snapshot only. */
  ref: number
  role: ElementRole
  label: string
  /** The type of an input (text, email, password, ...). */
  type: string
  /** The value of a field. Always empty for a sensitive field. */
  value: string
  /** A password, a card number, a code or a secret. The agent never reads or fills it. */
  sensitive: boolean
}

export interface PageSnapshot {
  url: string
  title: string
  /** The visible text, cut. */
  text: string
  elements: PageElement[]
}

/** The same words as the check for screen fields (agent-action.ts), plus names of card fields. */
const SECRET_WORDS =
  /pass(word|code|phrase)?\b|\bpin\b|\bcvv\b|\bcvc\b|secret|one[- ]time|\botp\b|cc-(number|csc|exp)|card.?number|\bssn\b/i

/** True when the label, the name or the type of a field says "secret". */
export const isSecretField = (label: string, type: string, autocomplete = ''): boolean =>
  type.toLowerCase() === 'password' || SECRET_WORDS.test(label) || SECRET_WORDS.test(autocomplete)

/**
 * The URL that the agent may open: `http:` or `https:`, with no user name or password. The text
 * of the prompt shows this address, so it is the address that the browser gets. A non-ASCII host
 * becomes its `xn--` form, so a look-alike name is easy to see.
 */
export function parseWebUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > MAX_URL) return null
  let u: URL
  try {
    u = new URL(raw.trim())
  } catch {
    return null
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
  if (u.username || u.password) return null
  const text = u.toString()
  return text.length <= MAX_URL ? text : null
}

const str = (v: unknown, n: number): string => oneLine(v, n)

/** Read a snapshot from the extension. Keeps only known fields and clips them. */
export function normalizeSnapshot(raw: unknown): PageSnapshot | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const url = parseWebUrl(o['url'])
  if (!url) return null
  const elements: PageElement[] = []
  const seen = new Set<number>()
  for (const item of Array.isArray(o['elements']) ? o['elements'] : []) {
    if (elements.length >= MAX_ELEMENTS) break
    if (!item || typeof item !== 'object') continue
    const e = item as Record<string, unknown>
    const ref = e['ref']
    if (typeof ref !== 'number' || !Number.isInteger(ref) || ref < 1 || ref > MAX_REF) continue
    if (seen.has(ref)) continue
    seen.add(ref)
    const role = ROLES.find((r) => r === e['role']) ?? 'other'
    const label = str(e['label'], MAX_LABEL)
    const type = str(e['type'], 20).toLowerCase()
    // The extension says `sensitive`, and the app checks again: the app does not trust it.
    const sensitive =
      e['sensitive'] === true || isSecretField(label, type, str(e['autocomplete'], 40))
    elements.push({
      ref,
      role,
      label,
      type,
      value: sensitive ? '' : str(e['value'], MAX_VALUE),
      sensitive
    })
  }
  return { url, title: str(o['title'], 200), text: str(o['text'], MAX_PAGE_TEXT), elements }
}

/** The text of a snapshot for the prompt of the model. The prompt puts it in a data block. */
export function describeSnapshot(s: PageSnapshot): string {
  const lines = s.elements.map((e) => {
    const kind = e.role === 'field' ? `field(${e.type || 'text'})` : e.role
    const value = e.sensitive ? ' [secret: not shown]' : e.value ? ` value="${e.value}"` : ''
    return `[${e.ref}] ${kind} "${e.label}"${value}`
  })
  return `url: ${s.url}\ntitle: ${s.title}\nelements:\n${lines.join('\n') || '(none)'}\ntext: ${s.text}`
}

/** The host of a URL, for the approval prompt. */
export function hostOf(url: string): string {
  try {
    return new URL(url).host
  } catch {
    return ''
  }
}

// ---- Messages ----

/** The extension sends these lines to the app. */
export type FromExtension =
  | { t: 'hello'; token?: string; pair?: string; browser: string }
  | { t: 'focus' }
  | { t: 'result'; id: number; ok: boolean; data?: unknown; error?: string }

/** The app sends these to the extension. `expect` lets the extension check that the page is the same. */
export type ToExtension =
  | { t: 'welcome'; token?: string }
  | { t: 'denied'; reason: string }
  | { t: 'cmd'; id: number; cmd: 'read' }
  | { t: 'cmd'; id: number; cmd: 'click'; ref: number; expect: Expect }
  | { t: 'cmd'; id: number; cmd: 'type'; ref: number; text: string; expect: Expect }
  | { t: 'cmd'; id: number; cmd: 'go'; url: string; expectUrl?: string }

export interface Expect {
  url: string
  label: string
}

export const MAX_LINE = 1_000_000

export function parseFromExtension(line: string): FromExtension | null {
  let raw: unknown
  try {
    raw = JSON.parse(line)
  } catch {
    return null
  }
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  switch (o['t']) {
    case 'hello':
      return {
        t: 'hello',
        browser: str(o['browser'], 20) || 'browser',
        ...(typeof o['token'] === 'string' ? { token: o['token'].slice(0, 200) } : {}),
        ...(typeof o['pair'] === 'string' ? { pair: o['pair'].slice(0, 20) } : {})
      }
    case 'focus':
      return { t: 'focus' }
    case 'result':
      if (typeof o['id'] !== 'number') return null
      return {
        t: 'result',
        id: o['id'],
        ok: o['ok'] === true,
        data: o['data'],
        ...(typeof o['error'] === 'string' ? { error: str(o['error'], 200) } : {})
      }
    default:
      return null
  }
}
