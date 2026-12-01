/** Error taxonomy shared by the API client (main) and the UI messages. No Electron imports. */

import { t, type MessageKey } from './i18n'

export type ErrorKind =
  | 'no-key'
  | 'bad-key'
  | 'no-credits'
  | 'rate-limit'
  | 'forbidden'
  | 'bad-request'
  | 'network'
  | 'timeout'
  | 'server'
  | 'mic'
  | 'capture'
  | 'unknown'

export type Stage = 'key' | 'mic' | 'stt' | 'capture' | 'chat' | 'tts'

export class AppError extends Error {
  constructor(
    readonly kind: ErrorKind,
    message: string,
    readonly stage?: Stage,
    readonly status?: number
  ) {
    super(message)
    this.name = 'AppError'
  }
}

/** Pull `error.message` out of an OpenRouter error body, if there is one. */
export function apiMessage(body: unknown): string | undefined {
  if (body && typeof body === 'object') {
    const err = (body as { error?: unknown }).error
    if (err && typeof err === 'object') {
      const m = (err as { message?: unknown }).message
      if (typeof m === 'string' && m) return m.slice(0, 300)
    }
  }
  return undefined
}

/** `error.code` of an OpenRouter error body (a number), if present. */
export function bodyCode(body: unknown): number | undefined {
  const err = (body as { error?: { code?: unknown } } | null)?.error
  return typeof err?.code === 'number' ? err.code : undefined
}

/** Map an HTTP status (or an `error.code` found inside a 200 body) to an error kind. */
export function kindForStatus(status: number): ErrorKind {
  if (status === 401) return 'bad-key'
  if (status === 402) return 'no-credits'
  if (status === 403) return 'forbidden'
  if (status === 408) return 'timeout'
  if (status === 429) return 'rate-limit'
  if (status >= 500) return 'server'
  if (status >= 400) return 'bad-request'
  return 'unknown'
}

const STAGE_KEY = {
  key: 'stage.key',
  mic: 'stage.mic',
  stt: 'stage.stt',
  capture: 'stage.capture',
  chat: 'stage.chat',
  tts: 'stage.tts'
} as const satisfies Record<Stage, MessageKey>

/** One-line, user-facing text for the bubble / settings. Never contains the key. */
export function userMessage(e: AppError): string {
  const stage = t(STAGE_KEY[e.stage ?? 'chat'])
  switch (e.kind) {
    case 'no-key':
      return t('error.noKey')
    case 'bad-key':
      return t('error.badKey')
    case 'no-credits':
      return t('error.noCredits')
    case 'rate-limit':
      return t('error.rateLimit')
    case 'forbidden':
      return t('error.forbidden', { stage, detail: e.message ? ' ' + e.message : '' })
    case 'network':
      return t('error.network')
    case 'timeout':
      return t('error.timeout', { stage: capital(stage) })
    case 'server':
      return t('error.server', { stage })
    case 'bad-request':
      return t('error.badRequest', { stage: capital(stage), detail: e.message })
    case 'mic':
      return e.message
    case 'capture':
      return t('error.capture', { detail: e.message })
    default:
      return t('error.unknown', { detail: e.message })
  }
}

function capital(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

export function toAppError(e: unknown, stage?: Stage): AppError {
  if (e instanceof AppError) return e
  return new AppError('unknown', e instanceof Error ? e.message : String(e), stage)
}
