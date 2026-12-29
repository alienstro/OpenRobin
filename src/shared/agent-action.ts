/**
 * The actions of an agent job and the rules about them. The model writes one JSON object for
 * each step. This file has no Electron imports, so the unit tests can run it.
 * The design is in docs/agent.md.
 */
import { t, type MessageKey } from './i18n'
import { HIDDEN_CHARS, MAX_TOOL_ARGS, SERVER_ID, describeToolCall } from './mcp'
import { MAX_REF, hostOf, parseWebUrl } from './browser'
import type { Point } from './pointing'
import type { AppId } from './agent-direct'
import { ReplyParser } from './reply'

export const MOUSE_BUTTONS = ['left', 'right', 'middle'] as const
export type MouseButton = (typeof MOUSE_BUTTONS)[number]
export const SCROLL_DIRS = ['up', 'down', 'left', 'right'] as const
export type ScrollDir = (typeof SCROLL_DIRS)[number]
/** What the model says about the field that holds the keyboard focus. */
export type FieldKind = 'text' | 'password' | 'unknown'

/** Keys that the agent may press alone. */
export const NAMED_KEYS = [
  'Enter',
  'Tab',
  'Backspace',
  'Delete',
  'Up',
  'Down',
  'Left',
  'Right',
  'Home',
  'End',
  'PageUp',
  'PageDown',
  'Space'
] as const
export const MODIFIERS = ['ctrl', 'alt', 'shift', 'meta'] as const
export type Modifier = (typeof MODIFIERS)[number]
/** Other names that models use, such as "cmd" on macOS. Without them each Mac shortcut fails. */
const MODIFIER_NAMES = new Map<string, Modifier>([
  ['control', 'ctrl'],
  ['option', 'alt'],
  ['opt', 'alt'],
  ['cmd', 'meta'],
  ['command', 'meta'],
  ['super', 'meta'],
  ['win', 'meta']
])

export interface KeyCombo {
  modifiers: Modifier[]
  /** A name from NAMED_KEYS or MEDIA_KEYS (direct commands only), or one letter or digit. */
  key: string
}

/** Where the model points: pixels of the image of one screen. */
interface Spot {
  x: number
  y: number
  screen: number
}

export type AgentAction =
  | ({ kind: 'move'; target: string } & Spot)
  | ({ kind: 'click'; button: MouseButton; count: 1 | 2; target: string } & Spot)
  | ({ kind: 'scroll'; dir: ScrollDir; amount: number; target: string } & Spot)
  | { kind: 'type'; text: string; field: FieldKind; target: string }
  | { kind: 'key'; combo: KeyCombo; field: FieldKind; target: string }
  /** A tool of an MCP server (docs/mcp.md). `argsText` is the JSON of `args`: the prompt shows it. */
  | { kind: 'tool'; server: string; tool: string; args: Record<string, unknown>; argsText: string }
  /** The browser extension (docs/browser-extension.md). Only `page_read` skips the approval prompt. */
  | { kind: 'page_read' }
  | { kind: 'page_click'; ref: number; label?: string; pageUrl?: string }
  | { kind: 'page_type'; ref: number; text: string; label?: string; pageUrl?: string }
  | { kind: 'page_go'; url: string }
  /** Direct commands only (agent-direct.ts). The model cannot write these kinds. */
  | { kind: 'open_app'; app: AppId }
  | { kind: 'web_search'; query: string }

/** An action that moves, clicks, scrolls or types. These need the approval of the user. */
export type ActionKind = AgentAction['kind']

/** The model ends the job with one of these. They do nothing on the screen. */
/** `suggest`: what the user may ask Robin to do next (ADR 0029). */
export type AgentEnd =
  { kind: 'done'; summary: string; suggest?: string[] } | { kind: 'fail'; reason: string }

export interface AgentReply {
  thought: string
  step: AgentAction | AgentEnd
}

export class ReplyError extends Error {}

export const MAX_TYPE_CHARS = 400
export const MAX_SCROLL = 15
const MAX_LABEL = 80
const MAX_ANSWER = 500
const MAX_SUGGEST = 3
const MAX_THOUGHT = 240

const clip = (s: unknown, n: number): string =>
  typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, n) : ''

/** The first JSON object in the text. The model may add a code fence or a few words. */
function extractJson(text: string): unknown {
  const start = text.indexOf('{')
  if (start < 0) throw new ReplyError('The reply holds no JSON object.')
  let depth = 0
  let inString = false
  for (let i = start; i < text.length; i++) {
    const c = text[i]
    if (inString) {
      if (c === '\\') i++
      else if (c === '"') inString = false
    } else if (c === '"') inString = true
    else if (c === '{') depth++
    else if (c === '}' && --depth === 0) {
      try {
        return JSON.parse(text.slice(start, i + 1))
      } catch {
        throw new ReplyError('The JSON of the reply is not valid.')
      }
    }
  }
  throw new ReplyError('The JSON of the reply is not complete.')
}

function pageRef(v: unknown): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > MAX_REF) {
    throw new ReplyError('"ref" must be the number of an element of the last page read.')
  }
  return v
}

const num = (v: unknown, name: string): number => {
  if (typeof v !== 'number' || !Number.isFinite(v))
    throw new ReplyError(`"${name}" must be a number.`)
  return v
}

function spot(a: Record<string, unknown>): Spot {
  const screen = a['screen'] === undefined ? 1 : num(a['screen'], 'screen')
  return { x: num(a['x'], 'x'), y: num(a['y'], 'y'), screen: Math.max(1, Math.round(screen)) }
}

const field = (a: Record<string, unknown>): FieldKind =>
  a['field'] === 'password' || a['field'] === 'text' ? a['field'] : 'unknown'

/** Parse "ctrl+a", "Enter", "shift+Tab". Returns null when the combo is not allowed. */
export function parseCombo(raw: string): KeyCombo | null {
  const parts = raw
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean)
  const key = parts.pop()
  if (!key || parts.length > 3) return null
  const modifiers: Modifier[] = []
  for (const p of parts) {
    const name = p.toLowerCase()
    const m = MODIFIERS.find((x) => x === name) ?? MODIFIER_NAMES.get(name)
    if (!m) return null
    if (!modifiers.includes(m)) modifiers.push(m)
  }
  const named = NAMED_KEYS.find((n) => n.toLowerCase() === key.toLowerCase())
  if (named) return { modifiers, key: named }
  if (/^[a-z0-9]$/i.test(key)) return { modifiers, key: key.toLowerCase() }
  return null
}

/**
 * The answer goes into the conversation: a tag from a web page must not get there (ADR 0029).
 * A removed part can leave a new tag, so this repeats until the text stays the same.
 */
function withoutTags(text: string): string {
  const parser = new ReplyParser()
  parser.push(text.replace(new RegExp(HIDDEN_CHARS, 'gu'), ''))
  parser.end()
  return parser.spoken === text ? text : withoutTags(parser.spoken)
}

/** Read the reply of the model for one step. Throws ReplyError when it has no valid step. */
export function parseAgentReply(text: string): AgentReply {
  const raw = extractJson(text)
  if (!raw || typeof raw !== 'object') throw new ReplyError('The reply is not an object.')
  const o = raw as Record<string, unknown>
  const thought = clip(o['thought'], MAX_THOUGHT)
  const a = o['action']
  if (!a || typeof a !== 'object') throw new ReplyError('The reply has no "action".')
  const act = a as Record<string, unknown>
  const target = clip(act['target'], MAX_LABEL)
  switch (act['type']) {
    case 'done': {
      const list = Array.isArray(act['suggest']) ? act['suggest'] : []
      const suggest = list
        .map((v) => clip(v, MAX_LABEL))
        .filter((s) => s && !HIDDEN_CHARS.test(s))
        .slice(0, MAX_SUGGEST)
      const summary = withoutTags(clip(act['summary'], MAX_ANSWER)) || 'Done.'
      return { thought, step: { kind: 'done', summary, ...(suggest.length ? { suggest } : {}) } }
    }
    case 'fail':
      return { thought, step: { kind: 'fail', reason: clip(act['reason'], 300) || 'Stopped.' } }
    case 'move':
      return { thought, step: { kind: 'move', target, ...spot(act) } }
    case 'click': {
      const button = MOUSE_BUTTONS.find((b) => b === act['button']) ?? 'left'
      const count = act['count'] === 2 ? 2 : 1
      return { thought, step: { kind: 'click', button, count, target, ...spot(act) } }
    }
    case 'scroll': {
      const dir = SCROLL_DIRS.find((d) => d === act['dir'])
      if (!dir) throw new ReplyError('"dir" must be up, down, left or right.')
      const amount = Math.min(
        MAX_SCROLL,
        Math.max(1, Math.round(num(act['amount'] ?? 3, 'amount')))
      )
      return { thought, step: { kind: 'scroll', dir, amount, target, ...spot(act) } }
    }
    case 'type': {
      if (typeof act['text'] !== 'string' || act['text'] === '') {
        throw new ReplyError('"text" must be a text.')
      }
      // Enter and Tab are keys. They need their own prompt, so they cannot hide in typed text.
      // Invisible and bidi characters would make the prompt show other text than the typed text.
      if (HIDDEN_CHARS.test(act['text'])) {
        throw new ReplyError(
          '"text" must not hold a new line, a control character or an invisible character.'
        )
      }
      if ([...act['text']].length > MAX_TYPE_CHARS) {
        throw new ReplyError(`"text" is longer than ${MAX_TYPE_CHARS} characters.`)
      }
      return { thought, step: { kind: 'type', text: act['text'], field: field(act), target } }
    }
    case 'key': {
      const combo = typeof act['key'] === 'string' ? parseCombo(act['key']) : null
      if (!combo) throw new ReplyError(`"key" is not an allowed key: ${clip(act['key'], 30)}`)
      return { thought, step: { kind: 'key', combo, field: field(act), target } }
    }
    case 'tool': {
      const server = typeof act['server'] === 'string' ? act['server'] : ''
      const tool = typeof act['tool'] === 'string' ? act['tool'] : ''
      if (!SERVER_ID.test(server)) throw new ReplyError('"server" must be the id of a server.')
      if (!/^[\w.-]{1,64}$/.test(tool)) throw new ReplyError('"tool" must be the name of a tool.')
      const args = act['args'] ?? {}
      if (!args || typeof args !== 'object' || Array.isArray(args)) {
        throw new ReplyError('"args" must be an object.')
      }
      const argsText = JSON.stringify(args)
      // JSON escapes new lines and control characters. Bidi and invisible characters stay, so
      // the prompt could show other text than the tool gets.
      if (HIDDEN_CHARS.test(argsText)) {
        throw new ReplyError('"args" must not hold an invisible character.')
      }
      if (argsText.length > MAX_TOOL_ARGS) {
        throw new ReplyError(`"args" is longer than ${MAX_TOOL_ARGS} characters.`)
      }
      return {
        thought,
        step: { kind: 'tool', server, tool, args: args as Record<string, unknown>, argsText }
      }
    }
    case 'page_read':
      return { thought, step: { kind: 'page_read' } }
    case 'page_click':
      return { thought, step: { kind: 'page_click', ref: pageRef(act['ref']) } }
    case 'page_type': {
      const text = act['text']
      if (typeof text !== 'string' || text === '') throw new ReplyError('"text" must be a text.')
      if (HIDDEN_CHARS.test(text)) {
        throw new ReplyError(
          '"text" must not hold a new line, a control character or an invisible character.'
        )
      }
      if ([...text].length > MAX_TYPE_CHARS) {
        throw new ReplyError(`"text" is longer than ${MAX_TYPE_CHARS} characters.`)
      }
      return { thought, step: { kind: 'page_type', ref: pageRef(act['ref']), text } }
    }
    case 'page_go': {
      const url = parseWebUrl(act['url'])
      if (!url) throw new ReplyError('"url" must be an http: or https: address with no password.')
      if (HIDDEN_CHARS.test(url))
        throw new ReplyError('"url" must not hold an invisible character.')
      return { thought, step: { kind: 'page_go', url } }
    }
    default:
      throw new ReplyError(`Unknown action type: ${clip(act['type'], 30)}`)
  }
}

export function isEnd(step: AgentAction | AgentEnd): step is AgentEnd {
  return step.kind === 'done' || step.kind === 'fail'
}

const SENSITIVE = /pass(word|code|phrase)?\b|\bpin\b|\bcvv\b|\bcvc\b|secret|one[- ]time|\botp\b/i

/**
 * The reason why the agent must not type into a field, or null. The model says what the field is.
 * This is a best effort: the approval of the user is the real guard.
 */
export function sensitiveReason(a: AgentAction): string | null {
  if (a.kind !== 'type' && a.kind !== 'key') return null
  if (a.field === 'password') return t('action.secretModel')
  if (SENSITIVE.test(a.target)) return t('action.secretLooks', { target: a.target })
  return null
}

/** Words of a control that sends, deletes or buys. A wrong match only adds a prompt. */
const RISKY =
  /\b(?:send|sent|submit|post|publish|reply|forward|delete|remove|erase|trash|discard|wipe|uninstall|buy|purchase|pay|payment|checkout|check out|order|subscribe|donate|transfer)\b/i
const MESSAGE_FIELD = /\b(?:message|chat|email|e-mail|mail|comment|reply|post|tweet|dm)\b/i
/** "sendEmail" and "delete_file" become "send Email" and "delete file". */
const words = (name: string): string =>
  name.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_\-./]+/g, ' ')

/**
 * True when the action may send a message, delete data or make a purchase. Smart mode asks for
 * such an action, also after a job grant (ADR 0021). This is a best effort, like sensitiveReason.
 */
export function isRisky(a: AgentAction): boolean {
  switch (a.kind) {
    case 'click':
      return RISKY.test(a.target)
    case 'page_click':
      return RISKY.test(a.label ?? '')
    case 'key':
      if (a.combo.key === 'Delete' || a.combo.key === 'Backspace') return true
      if (a.combo.key === 'Enter' && MESSAGE_FIELD.test(a.target)) return true
      return RISKY.test(a.target)
    case 'tool':
      // A generic tool can name the act in its arguments, as {"action":"delete"}.
      return RISKY.test(words(a.tool)) || RISKY.test(words(a.argsText))
    default:
      return false
  }
}

/** The text of the approval prompt and the job log. */
export function describeAction(a: AgentAction): string {
  if (a.kind === 'tool') return describeToolCall(a.server, a.tool, a.argsText)
  switch (a.kind) {
    case 'page_read':
      return t('action.pageRead')
    case 'page_click':
      return t('action.pageClick', {
        label: a.label ?? t('action.element', { ref: a.ref }),
        page: a.pageUrl ? ` (${hostOf(a.pageUrl)})` : ''
      })
    case 'page_type':
      return t('action.pageType', {
        text: a.text,
        label: a.label ?? t('action.element', { ref: a.ref }),
        page: a.pageUrl ? ` (${hostOf(a.pageUrl)})` : ''
      })
    case 'page_go':
      return t('action.pageGo', { url: a.url })
    case 'open_app':
      return t('action.openApp', { app: appName(a.app) })
    case 'web_search':
      return t('action.webSearch', { query: a.query })
  }
  const at =
    a.kind === 'type' || a.kind === 'key'
      ? ''
      : t('action.at', { target: a.target || `${a.x},${a.y}` })
  switch (a.kind) {
    case 'move':
      return t('action.move', { at })
    case 'click': {
      if (a.count === 2) return t('action.doubleClick', { at })
      if (a.button === 'left') return t('action.click', { at })
      return t('action.buttonClick', { button: t(BUTTON_KEY[a.button]), at })
    }
    case 'scroll':
      return t('action.scroll', { dir: t(DIR_KEY[a.dir]), amount: a.amount, at })
    case 'type': {
      // The prompt shows all of the text: the user must see what will be typed.
      const into = a.target ? t('action.typeInto', { target: a.target }) : ''
      return t('action.type', { text: a.text, into })
    }
    case 'key':
      return t('action.key', { combo: [...a.combo.modifiers, a.combo.key].join('+') })
  }
}

const APP_KEY = {
  calculator: 'app.calculator',
  terminal: 'app.terminal',
  files: 'app.files',
  'text-editor': 'app.textEditor',
  'system-settings': 'app.systemSettings'
} as const satisfies Record<AppId, MessageKey>

export const appName = (app: AppId): string => t(APP_KEY[app])

const BUTTON_KEY = {
  left: 'action.button.left',
  right: 'action.button.right',
  middle: 'action.button.middle'
} as const satisfies Record<MouseButton, MessageKey>

const DIR_KEY = {
  up: 'action.dir.up',
  down: 'action.dir.down',
  left: 'action.dir.left',
  right: 'action.dir.right'
} as const satisfies Record<ScrollDir, MessageKey>

/** An action after the app mapped the pixels of the model to global logical pixels. */
export type ResolvedAction = AgentAction & {
  /** Global logical position of the target, for the actions that point. */
  at?: Point
  /** Display that holds the target, for the drawing. */
  displayId?: number
  /** The position inside the overlay of that display. */
  local?: Point
}

/** The error text that goes back to the model when its reply was not valid. */
export const REPLY_HELP =
  'Your last reply was not valid. Reply with one JSON object only: {"thought": "...", "action": {...}}.'
