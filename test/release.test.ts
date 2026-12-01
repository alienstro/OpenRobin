import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { fillPkgbuild, sumOf } from '../scripts/aur-pkgbuild.mjs'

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

  it('takes the manifest version from the tag, with no prerelease part', () => {
    const out = mkdtempSync(join(tmpdir(), 'openrobin-zip-'))
    dirs.push(out)
    execFileSync('node', ['scripts/zip-extension.mjs', 'v0.3.0-rc.1', out])
    const manifest = (name: string): { version: string } =>
      JSON.parse(
        execFileSync(
          'python3',
          [
            '-c',
            'import sys,zipfile;sys.stdout.write(zipfile.ZipFile(sys.argv[1]).read("manifest.json").decode())',
            join(out, name)
          ],
          { encoding: 'utf8' }
        )
      )
    expect(manifest('OpenRobin-extension-chromium-v0.3.0-rc.1.zip').version).toBe('0.3.0')
    expect(manifest('OpenRobin-extension-firefox-v0.3.0-rc.1.zip').version).toBe('0.3.0')
  })

  it('leaves no work folder in out/, so the build never packs it', () => {
    const out = mkdtempSync(join(tmpdir(), 'openrobin-zip-'))
    dirs.push(out)
    execFileSync('node', ['scripts/zip-extension.mjs', 'vTEST', out])
    expect(existsSync('out/extension-zip')).toBe(false)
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

describe('AUR PKGBUILD', () => {
  const template = readFileSync('packaging/aur/PKGBUILD', 'utf8')
  const a = 'a'.repeat(64)
  const b = 'b'.repeat(64)
  const sums = `${a}  OpenRobin-0.2.0-x86_64.AppImage\n${b}  OpenRobin-0.2.0-arm64.AppImage\n`

  it('does not commit SKIP: a template that makepkg cannot run by mistake', () => {
    expect(template).not.toMatch(/=\('SKIP'\)/)
  })

  it('makes every folder of the package readable for a normal user', () => {
    expect(template).toMatch(/find "\$pkgdir\/opt\/openrobin" -type d -exec chmod 755/)
  })

  it('fills the version and the three sums', () => {
    const c = 'c'.repeat(64)
    const out = fillPkgbuild(template, '0.2.0', sums, c)
    expect(out).toMatch(/^pkgver=0\.2\.0$/m)
    expect(out).toContain(`sha256sums=('${c}')`)
    expect(out).toContain(`sha256sums_x86_64=('${a}')`)
    expect(out).toContain(`sha256sums_aarch64=('${b}')`)
  })

  it('refuses a prerelease version and a missing file', () => {
    expect(() => fillPkgbuild(template, '0.3.0-rc.1', sums, a)).toThrow(/stable version/)
    expect(() => sumOf(sums, 'OpenRobin-0.2.0-riscv.AppImage')).toThrow(/No sum/)
  })
})

describe('release workflow', () => {
  const yml = readFileSync('.github/workflows/release.yml', 'utf8')

  it('marks a tag with a prerelease part as a prerelease, so it never becomes the latest release', () => {
    expect(yml).toMatch(/\*-\*\) flags="--prerelease"/)
  })

  it('pins each action to a full commit SHA', () => {
    const uses = [...yml.matchAll(/uses: (\S+)/g)].map((m) => m[1])
    expect(uses.length).toBeGreaterThan(0)
    for (const u of uses) expect(u).toMatch(/@[0-9a-f]{40}$/)
  })
})
