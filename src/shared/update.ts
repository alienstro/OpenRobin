/** How this install gets new versions (see docs/adr/0003). */
export type UpdateKind =
  /** Linux AppImage: electron-updater downloads, and the user picks the restart. */
  | 'download'
  /** macOS: the app has no Apple signature, so the app only shows a link to the release page. */
  | 'notify'
  /** A dev run, or a package manager owns the files (AUR). No check. */
  | 'none'

export function updateKind(opts: {
  platform: string
  packaged: boolean
  /** The `APPIMAGE` env var: set only when the app runs from an AppImage. */
  appImage: boolean
}): UpdateKind {
  if (!opts.packaged) return 'none'
  if (opts.platform === 'darwin') return 'notify'
  if (opts.platform === 'linux' && opts.appImage) return 'download'
  return 'none'
}

export type UpdateState =
  | { kind: UpdateKind; phase: 'idle' }
  | { kind: UpdateKind; phase: 'checking' }
  | { kind: UpdateKind; phase: 'current' }
  | { kind: UpdateKind; phase: 'available'; version: string; url: string }
  | { kind: UpdateKind; phase: 'downloading'; version: string; url: string }
  | { kind: UpdateKind; phase: 'ready'; version: string; url: string }
  | { kind: UpdateKind; phase: 'error'; message: string }

/**
 * True when `latest` is a higher release than `current`. A pre-release counts as lower.
 * A stable install never takes a pre-release, even a higher one (ADR 0002).
 */
export function isNewer(latest: string, current: string): boolean {
  const parse = (v: string): { n: number[]; pre: boolean } | null => {
    const m = /^v?(\d+)\.(\d+)\.(\d+)(-[0-9A-Za-z.-]+)?(\+.*)?$/.exec(v.trim())
    return m ? { n: [Number(m[1]), Number(m[2]), Number(m[3])], pre: !!m[4] } : null
  }
  const a = parse(latest)
  const b = parse(current)
  if (!a || !b) return false
  if (a.pre && !b.pre) return false
  for (let i = 0; i < 3; i++) {
    if (a.n[i] !== b.n[i]) return a.n[i]! > b.n[i]!
  }
  return b.pre && !a.pre
}

export const RELEASES_URL = 'https://github.com/alienstro/OpenRobin/releases'
/** Only a link to the release page of this project may open from an update message. */
export const isReleaseUrl = (url: string): boolean => url.startsWith(`${RELEASES_URL}`)

/** Read the newest published release from the GitHub `releases/latest` answer. */
export function parseLatestRelease(json: unknown): { version: string; url: string } | null {
  if (!json || typeof json !== 'object') return null
  const o = json as Record<string, unknown>
  if (o['draft'] === true || o['prerelease'] === true) return null
  const tag = o['tag_name']
  if (typeof tag !== 'string' || !/^v\d+\.\d+\.\d+/.test(tag)) return null
  const url = o['html_url']
  return {
    version: tag.slice(1),
    url: typeof url === 'string' && isReleaseUrl(url) ? url : `${RELEASES_URL}/tag/${tag}`
  }
}

/** The check runs at start and then once in this time. */
export const CHECK_EVERY_MS = 24 * 60 * 60 * 1000
