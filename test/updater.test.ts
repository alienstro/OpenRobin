import { describe, expect, it, vi } from 'vitest'
import { isNewer, parseLatestRelease, updateKind, type UpdateState } from '../src/shared/update'

// updater.ts imports electron: stub what the pure service needs.
vi.mock('electron', () => ({
  BrowserWindow: {},
  app: {},
  dialog: {},
  shell: {}
}))
vi.mock('electron-updater', () => ({ default: { autoUpdater: {} } }))
vi.mock('../src/main/settings-store', () => ({ getSettings: () => ({ updateChecks: true }) }))
vi.mock('../src/main/log', () => ({ log: () => undefined }))

const { createUpdateService } = await import('../src/main/updater')

describe('updateKind', () => {
  it('picks the update path for each install', () => {
    expect(updateKind({ platform: 'linux', packaged: true, appImage: true })).toBe('download')
    expect(updateKind({ platform: 'linux', packaged: true, appImage: false })).toBe('none')
    expect(updateKind({ platform: 'darwin', packaged: true, appImage: false })).toBe('notify')
    expect(updateKind({ platform: 'darwin', packaged: false, appImage: false })).toBe('none')
  })
})

describe('isNewer', () => {
  it('compares versions', () => {
    expect(isNewer('0.2.0', '0.1.9')).toBe(true)
    expect(isNewer('1.0.0', '0.9.9')).toBe(true)
    expect(isNewer('0.1.0', '0.1.0')).toBe(false)
    expect(isNewer('0.1.0', '0.2.0')).toBe(false)
    expect(isNewer('0.2.0-rc.1', '0.2.0')).toBe(false)
    expect(isNewer('0.2.0', '0.2.0-rc.1')).toBe(true)
    expect(isNewer('junk', '0.1.0')).toBe(false)
  })

  it('never offers a pre-release to a stable install, even a higher one', () => {
    expect(isNewer('0.3.0-rc.1', '0.2.0')).toBe(false)
    expect(isNewer('1.0.0-beta.2', '0.9.0')).toBe(false)
  })
})

describe('parseLatestRelease', () => {
  it('reads a published release', () => {
    expect(
      parseLatestRelease({
        tag_name: 'v0.2.0',
        html_url: 'https://github.com/alienstro/OpenRobin/releases/tag/v0.2.0'
      })
    ).toEqual({
      version: '0.2.0',
      url: 'https://github.com/alienstro/OpenRobin/releases/tag/v0.2.0'
    })
  })
  it('ignores a draft, a pre-release, a bad tag and a foreign link', () => {
    expect(parseLatestRelease({ tag_name: 'v1.0.0', draft: true })).toBeNull()
    expect(parseLatestRelease({ tag_name: 'v1.0.0', prerelease: true })).toBeNull()
    expect(parseLatestRelease({ tag_name: 'nightly' })).toBeNull()
    expect(parseLatestRelease(null)).toBeNull()
    expect(
      parseLatestRelease({ tag_name: 'v1.0.0', html_url: 'https://evil.example/x' })?.url
    ).toBe('https://github.com/alienstro/OpenRobin/releases/tag/v1.0.0')
  })
})

function setup(opts: {
  kind: 'download' | 'notify' | 'none'
  found: { version: string; url: string; download?: Promise<unknown> } | null
  enabled?: boolean
}) {
  const states: UpdateState[] = []
  const told: string[] = []
  const install = vi.fn()
  const check = vi.fn(async () => opts.found)
  let tick: (() => void) | null = null
  const svc = createUpdateService({
    kind: opts.kind,
    backend: { check, install },
    currentVersion: '0.1.0',
    isEnabled: () => opts.enabled ?? true,
    onState: (s) => states.push(s),
    onNewVersion: (s) => told.push(`${s.phase}:${s.version}`),
    setTimer: (fn) => ((tick = fn), 1),
    clearTimer: () => undefined
  })
  return { svc, states, told, install, check, tick: () => tick?.() }
}

describe('update service', () => {
  it('Mac: shows a link and never downloads or installs', async () => {
    const t = setup({ kind: 'notify', found: { version: '0.2.0', url: 'https://x' } })
    const s = await t.svc.checkNow()
    expect(s.phase).toBe('available')
    expect(t.told).toEqual(['available:0.2.0'])
    t.svc.restart()
    expect(t.install).not.toHaveBeenCalled()
  })

  it('Linux: loads the file, then waits for the user before the restart', async () => {
    const t = setup({
      kind: 'download',
      found: { version: '0.2.0', url: 'https://x', download: Promise.resolve() }
    })
    const s = await t.svc.checkNow()
    expect(s.phase).toBe('ready')
    expect(t.states.map((x) => x.phase)).toEqual(['checking', 'downloading', 'ready'])
    expect(t.install).not.toHaveBeenCalled()
    t.svc.restart()
    expect(t.install).toHaveBeenCalledOnce()
  })

  it('does not install when no update is ready', async () => {
    const t = setup({ kind: 'download', found: null })
    await t.svc.checkNow()
    t.svc.restart()
    expect(t.install).not.toHaveBeenCalled()
  })

  it('keeps a finished download when a later check fails or runs', async () => {
    const t = setup({
      kind: 'download',
      found: { version: '0.2.0', url: 'https://x', download: Promise.resolve() }
    })
    await t.svc.checkNow()
    t.check.mockRejectedValueOnce(new Error('offline'))
    const s = await t.svc.checkNow()
    expect(s.phase).toBe('ready')
    expect(t.check).toHaveBeenCalledOnce()
    t.tick()
    expect(t.svc.state().phase).toBe('ready')
    t.svc.restart()
    expect(t.install).toHaveBeenCalledOnce()
  })

  it('starts the restart one time and lets the user try again after a failure', async () => {
    const t = setup({
      kind: 'download',
      found: { version: '0.2.0', url: 'https://x', download: Promise.resolve() }
    })
    await t.svc.checkNow()
    t.install.mockRejectedValueOnce(new Error('spawn failed'))
    t.svc.restart()
    t.svc.restart()
    expect(t.install).toHaveBeenCalledOnce()
    await Promise.resolve()
    await Promise.resolve()
    t.svc.restart()
    expect(t.install).toHaveBeenCalledTimes(2)
  })

  it('says current for an old or equal version', async () => {
    const t = setup({ kind: 'notify', found: { version: '0.1.0', url: 'https://x' } })
    expect((await t.svc.checkNow()).phase).toBe('current')
    expect(t.told).toEqual([])
  })

  it('tells the user one time for each version', async () => {
    const t = setup({ kind: 'notify', found: { version: '0.2.0', url: 'https://x' } })
    await t.svc.checkNow()
    await t.svc.checkNow()
    expect(t.told).toHaveLength(1)
  })

  it('reports an error with a message', async () => {
    const t = setup({ kind: 'notify', found: null })
    t.check.mockRejectedValueOnce(new Error('offline'))
    const s = await t.svc.checkNow()
    expect(s).toEqual({ kind: 'notify', phase: 'error', message: 'offline' })
  })

  it('checks at start and each day only when the switch is on', async () => {
    const off = setup({ kind: 'notify', found: null, enabled: false })
    off.svc.start()
    off.tick()
    expect(off.check).not.toHaveBeenCalled()
    const on = setup({ kind: 'notify', found: null })
    on.svc.start()
    await Promise.resolve()
    expect(on.check).toHaveBeenCalledOnce()
  })

  it('checks nothing in a dev run or a package-manager install', async () => {
    const t = setup({ kind: 'none', found: { version: '9.9.9', url: 'https://x' } })
    t.svc.start()
    await t.svc.checkNow()
    expect(t.check).not.toHaveBeenCalled()
  })

  it('Check now works when the switch is off', async () => {
    const t = setup({ kind: 'notify', found: null, enabled: false })
    expect((await t.svc.checkNow()).phase).toBe('current')
  })
})
