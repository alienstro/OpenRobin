/** Error taxonomy shared by the API client (main) and the UI messages. No Electron imports. */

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

const STAGE_LABEL: Record<Stage, string> = {
  key: 'API key',
  mic: 'microphone',
  stt: 'speech-to-text',
  capture: 'screen capture',
  chat: 'the AI model',
  tts: 'voice'
}

/** One-line, user-facing text for the bubble / settings. Never contains the key. */
export function userMessage(e: AppError): string {
  switch (e.kind) {
    case 'no-key':
      return 'No OpenRouter API key yet. Open settings and paste one.'
    case 'bad-key':
      return 'OpenRouter rejected the API key. Check it in settings.'
    case 'no-credits':
      return 'Your OpenRouter account is out of credits. Add some at openrouter.ai/credits.'
    case 'rate-limit':
      return 'OpenRouter is rate limiting you. Try again in a moment.'
    case 'forbidden':
      return `OpenRouter refused the request (${STAGE_LABEL[e.stage ?? 'chat']}).${e.message ? ' ' + e.message : ''}`
    case 'network':
      return "Can't reach OpenRouter. Check your internet connection."
    case 'timeout':
      return `${capital(STAGE_LABEL[e.stage ?? 'chat'])} took too long. Try again.`
    case 'server':
      return `OpenRouter had a problem (${STAGE_LABEL[e.stage ?? 'chat']}). Try again.`
    case 'bad-request':
      return `${capital(STAGE_LABEL[e.stage ?? 'chat'])} request failed: ${e.message}. Check the model in settings.`
    case 'mic':
      return e.message
    case 'capture':
      return `Couldn't capture the screen: ${e.message}`
    default:
      return `Something went wrong: ${e.message}`
  }
}

function capital(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

export function toAppError(e: unknown, stage?: Stage): AppError {
  if (e instanceof AppError) return e
  return new AppError('unknown', e instanceof Error ? e.message : String(e), stage)
}
