/**
 * Direct commands (ADR 0020, ADR 0021): a fixed list of complete user commands that run as one
 * action, with no model request. Only text of the user comes here, never text of the model or of
 * the screen. This file has no Electron imports, so the unit tests can run it.
 */
import { directSite } from './agent-command'
import { parseCombo, type AgentAction, type KeyCombo } from './agent-action'

/** The groups that Smart permissions can allow one by one (ADR 0021). */
export const SMART_CATEGORIES = ['navigation', 'apps', 'media', 'search'] as const
export type SmartCategory = (typeof SMART_CATEGORIES)[number]
export type SmartCategories = Record<SmartCategory, boolean>

/** Keys that only direct commands press. The model cannot ask for them (see parseCombo). */
export const MEDIA_KEYS = [
  'PlayPause',
  'NextTrack',
  'PreviousTrack',
  'VolumeUp',
  'VolumeDown',
  'Mute'
] as const

/** The apps that "open <app>" starts. Each one has a fixed command for each platform. */
export const APPS = ['calculator', 'terminal', 'files', 'text-editor', 'system-settings'] as const
export type AppId = (typeof APPS)[number]

export type DirectAction =
  | Extract<AgentAction, { kind: 'key' }>
  | Extract<AgentAction, { kind: 'open_app' | 'web_search' | 'page_go' }>

export interface DirectCommand {
  category: SmartCategory
  action: DirectAction
}

const NAVIGATION = new Map([
  ['next tab', 'ctrl+Tab'],
  ['previous tab', 'ctrl+shift+Tab'],
  ['scroll down', 'PageDown'],
  ['scroll up', 'PageUp'],
  ['page down', 'PageDown'],
  ['page up', 'PageUp']
])

// "play", "pause", "mute" and "unmute" press one toggle key: macOS has no separate keys.
const MEDIA = new Map<string, (typeof MEDIA_KEYS)[number]>([
  ['play', 'PlayPause'],
  ['pause', 'PlayPause'],
  ['resume', 'PlayPause'],
  ['play music', 'PlayPause'],
  ['pause music', 'PlayPause'],
  ['next track', 'NextTrack'],
  ['next song', 'NextTrack'],
  ['previous track', 'PreviousTrack'],
  ['previous song', 'PreviousTrack'],
  ['volume up', 'VolumeUp'],
  ['volume down', 'VolumeDown'],
  ['mute', 'Mute'],
  ['unmute', 'Mute']
])

const APP_NAMES = new Map<string, AppId>([
  ['calculator', 'calculator'],
  ['terminal', 'terminal'],
  ['files', 'files'],
  ['file manager', 'files'],
  ['finder', 'files'],
  ['text editor', 'text-editor'],
  ['system settings', 'system-settings']
])

const OPEN = /^(?:open|launch|start) (?:the )?(.+)$/i
const SEARCH = /^(?:search(?: the web)? for|google) (.+)$/i
export const MAX_QUERY = 200
/** A word that joins two requests, or a mark that splits them. Such a query goes to the model. */
const MIXED = /\b(?:and|then|also|after|before)\b|[,;:\n\r\t]|[.?!] /i

const keyAction = (combo: KeyCombo, target: string): DirectAction => ({
  kind: 'key',
  combo,
  field: 'unknown',
  target
})

/** The search query, or null when it is empty, too long or holds more than one request. */
function searchQuery(raw: string): string | null {
  const q = raw.trim()
  if (!q || q.length > MAX_QUERY || MIXED.test(q)) return null
  return q
}

/**
 * The direct command of a complete user request, or undefined. Only the whole text counts: a
 * question, a negative word or a second request goes to the model, as before.
 */
export function directCommand(text: string): DirectCommand | undefined {
  const said = text
    .trim()
    .replace(/[.!]+$/, '')
    .replace(/\s+/g, ' ')
  const lower = said.toLowerCase()
  const url = directSite(text)
  if (url) return { category: 'navigation', action: { kind: 'page_go', url } }
  const nav = NAVIGATION.get(lower)
  const navCombo = nav ? parseCombo(nav) : null
  if (navCombo) return { category: 'navigation', action: keyAction(navCombo, said) }
  const media = MEDIA.get(lower)
  if (media) return { category: 'media', action: keyAction({ modifiers: [], key: media }, said) }
  const app = APP_NAMES.get(OPEN.exec(lower)?.[1] ?? '')
  if (app) return { category: 'apps', action: { kind: 'open_app', app } }
  const found = SEARCH.exec(said)?.[1]
  const query = found ? searchQuery(found) : null
  if (query) return { category: 'search', action: { kind: 'web_search', query } }
  return undefined
}

const sameCombo = (a: KeyCombo, b: KeyCombo): boolean =>
  a.key === b.key &&
  a.modifiers.length === b.modifiers.length &&
  a.modifiers.every((m) => b.modifiers.includes(m))

/**
 * The category of an action when it is one of the fixed direct actions, or null. The gate checks
 * the actual action with this, not only the source (ADR 0021).
 */
export function directCategory(a: AgentAction): SmartCategory | null {
  switch (a.kind) {
    case 'key': {
      if (a.combo.modifiers.length === 0 && MEDIA_KEYS.some((k) => k === a.combo.key))
        return 'media'
      const nav = [...new Set(NAVIGATION.values())].map((k) => parseCombo(k))
      return nav.some((c) => c && sameCombo(c, a.combo)) ? 'navigation' : null
    }
    case 'open_app':
      return APPS.includes(a.app) ? 'apps' : null
    case 'web_search':
      return searchQuery(a.query) === a.query ? 'search' : null
    default:
      return null
  }
}

/** The web address of a search. The query is data: it goes into the address encoded. */
export const searchUrl = (query: string): string =>
  `https://duckduckgo.com/?q=${encodeURIComponent(query)}`

/** macOS bundle ids. `open -b` finds the app in any folder and in each macOS version. */
const MAC_BUNDLE: Record<AppId, string> = {
  calculator: 'com.apple.calculator',
  terminal: 'com.apple.Terminal',
  files: 'com.apple.finder',
  'text-editor': 'com.apple.TextEdit',
  'system-settings': 'com.apple.systempreferences'
}

/** Linux programs, in order. The first one on the PATH runs. */
const LINUX_APPS: Record<Exclude<AppId, 'files'>, string[]> = {
  calculator: ['gnome-calculator', 'kcalc', 'kalk', 'galculator', 'mate-calc', 'xcalc'],
  terminal: ['x-terminal-emulator', 'konsole', 'gnome-terminal', 'kgx', 'xfce4-terminal', 'xterm'],
  'text-editor': ['gnome-text-editor', 'gedit', 'kate', 'kwrite', 'mousepad', 'xed', 'pluma'],
  'system-settings': ['systemsettings', 'gnome-control-center', 'xfce4-settings-manager']
}

/**
 * The fixed command that starts an app, or null when no known program is there. No shell runs
 * the command, and no text of the user goes into it.
 */
export function appCommand(
  app: AppId,
  platform: string,
  onPath: (program: string) => boolean,
  home: string
): { file: string; args: string[] } | null {
  if (platform === 'darwin') return { file: '/usr/bin/open', args: ['-b', MAC_BUNDLE[app]] }
  if (platform !== 'linux') return null
  // The home folder opens in the file manager that the desktop chose.
  if (app === 'files') return onPath('xdg-open') ? { file: 'xdg-open', args: [home] } : null
  const program = LINUX_APPS[app].find(onPath)
  return program ? { file: program, args: [] } : null
}
