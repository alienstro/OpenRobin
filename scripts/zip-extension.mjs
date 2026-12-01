// Make the two browser extension zips for a release.
// Usage: node scripts/zip-extension.mjs <tag> [output folder]   (default folder: dist)
import { execFileSync } from 'node:child_process'
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { firefoxManifest } from './firefox-extension.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')
const tag = process.argv[2]
if (!tag) throw new Error('Usage: node scripts/zip-extension.mjs <tag> [output folder]')
const outDir = resolve(process.argv[3] ?? join(root, 'dist'))

/** The extension version of a tag: "v0.3.0-rc.1" gives "0.3.0". The browsers accept only numbers and dots. */
function extensionVersion(tag, fallback) {
  const m = /^v(\d+(?:\.\d+){0,3})/.exec(tag)
  return m ? m[1] : fallback
}

/** Zip the files of `dir` into `zip`, with manifest.json at the top of the zip. */
async function zip(dir, zipPath) {
  const names = await readdir(dir)
  execFileSync('python3', ['-m', 'zipfile', '-c', zipPath, ...names], { cwd: dir })
}

// A temp folder keeps the work files out of the build folder, so they never reach app.asar.
const work = await mkdtemp(join(tmpdir(), 'openrobin-extension-'))
await mkdir(outDir, { recursive: true })
const src = join(root, 'extension')
const manifest = JSON.parse(await readFile(join(src, 'manifest.json'), 'utf8'))
manifest.version = extensionVersion(tag, manifest.version)

const chromium = join(work, 'chromium')
await cp(src, chromium, { recursive: true })
await writeFile(join(chromium, 'manifest.json'), JSON.stringify(manifest, null, 2))
await rm(join(outDir, `OpenRobin-extension-chromium-${tag}.zip`), { force: true })
await zip(chromium, join(outDir, `OpenRobin-extension-chromium-${tag}.zip`))

const firefox = join(work, 'firefox')
await cp(src, firefox, { recursive: true })
await writeFile(join(firefox, 'manifest.json'), JSON.stringify(firefoxManifest(manifest), null, 2))
await rm(join(outDir, `OpenRobin-extension-firefox-${tag}.zip`), { force: true })
await zip(firefox, join(outDir, `OpenRobin-extension-firefox-${tag}.zip`))
await rm(work, { recursive: true, force: true })
console.log(`Extension zips in ${outDir}`)
