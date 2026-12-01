import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

describe('release version', () => {
  it('removes the v from a tag', () => {
    const out = execFileSync('scripts/release-version.sh', ['v1.2.3-rc.1'], { encoding: 'utf8' })
    expect(out.trim()).toBe('1.2.3-rc.1')
  })
})

describe('extension zips', () => {
  it('makes a Chromium zip and a Firefox zip with manifest.json at the top', () => {
    const out = mkdtempSync(join(tmpdir(), 'openrobin-zip-'))
    dirs.push(out)
    execFileSync('node', ['scripts/zip-extension.mjs', 'vTEST', out])
    expect(readdirSync(out).sort()).toEqual([
      'OpenRobin-extension-chromium-vTEST.zip',
      'OpenRobin-extension-firefox-vTEST.zip'
    ])
    const list = (name: string): string =>
      execFileSync('python3', ['-m', 'zipfile', '-l', join(out, name)], { encoding: 'utf8' })
    expect(list('OpenRobin-extension-chromium-vTEST.zip')).toMatch(/^manifest\.json/m)
    expect(list('OpenRobin-extension-firefox-vTEST.zip')).toMatch(/^manifest\.json/m)
  })
})

describe('electron-builder files', () => {
  it('starts each files list with a positive pattern, so src, docs and tests stay out of the app', () => {
    const yml = readFileSync('electron-builder.yml', 'utf8')
    const lists = [...yml.matchAll(/^ *files:\n( *- .*\n)/gm)]
    expect(lists.length).toBeGreaterThanOrEqual(3)
    for (const m of lists) expect(m[1]).not.toMatch(/- '?!/)
  })
})
