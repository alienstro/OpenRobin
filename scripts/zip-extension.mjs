// Make the two browser extension zips for a release.
// Usage: node scripts/zip-extension.mjs <tag> [output folder]   (default folder: dist)
import { execFileSync } from 'node:child_process'
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { firefoxManifest } from './firefox-extension.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')
const tag = process.argv[2]
if (!tag) throw new Error('Usage: node scripts/zip-extension.mjs <tag> [output folder]')
const outDir = resolve(process.argv[3] ?? join(root, 'dist'))
const work = join(root, 'out', 'extension-zip')

/** Zip the files of `dir` into `zip`, with manifest.json at the top of the zip. */
async function zip(dir, zipPath) {
  const names = await readdir(dir)
  execFileSync('python3', ['-m', 'zipfile', '-c', zipPath, ...names], { cwd: dir })
}

await rm(work, { recursive: true, force: true })
await mkdir(outDir, { recursive: true })
const src = join(root, 'extension')
const manifest = JSON.parse(await readFile(join(src, 'manifest.json'), 'utf8'))

const chromium = join(work, 'chromium')
await cp(src, chromium, { recursive: true })
await rm(join(outDir, `OpenRobin-extension-chromium-${tag}.zip`), { force: true })
await zip(chromium, join(outDir, `OpenRobin-extension-chromium-${tag}.zip`))

const firefox = join(work, 'firefox')
await cp(src, firefox, { recursive: true })
await writeFile(join(firefox, 'manifest.json'), JSON.stringify(firefoxManifest(manifest), null, 2))
await rm(join(outDir, `OpenRobin-extension-firefox-${tag}.zip`), { force: true })
await zip(firefox, join(outDir, `OpenRobin-extension-firefox-${tag}.zip`))
console.log(`Extension zips in ${outDir}`)
