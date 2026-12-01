// Build the Firefox copy of the extension. Firefox warns about the Chromium `key` of the
// manifest ("Warning processing key") and does not use `background.service_worker`.
// Usage: node scripts/firefox-extension.mjs [output folder]   (default: out/extension-firefox)
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** The manifest for Firefox: the Chromium-only fields removed. */
export function firefoxManifest(manifest) {
  const rest = { ...manifest }
  delete rest.key
  const background = { ...rest.background }
  delete background.service_worker
  return { ...rest, background }
}

const here = dirname(fileURLToPath(import.meta.url))
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const src = join(here, '..', 'extension')
  const out = resolve(process.argv[2] ?? join(here, '..', 'out', 'extension-firefox'))
  await rm(out, { recursive: true, force: true })
  await mkdir(out, { recursive: true })
  await cp(src, out, { recursive: true })
  const manifest = JSON.parse(await readFile(join(src, 'manifest.json'), 'utf8'))
  await writeFile(join(out, 'manifest.json'), JSON.stringify(firefoxManifest(manifest), null, 2))
  console.log(`Firefox extension: ${out}`)
}
