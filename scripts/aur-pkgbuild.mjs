// Write the AUR PKGBUILD of a release: the real version and the real SHA-256 sums.
// Usage: node scripts/aur-pkgbuild.mjs <tag> <SHA256SUMS file> <LICENSE file> <output file>
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))

/** The sum of a file name in the text of a SHA256SUMS file. */
export function sumOf(sums, name) {
  for (const line of sums.split('\n')) {
    const m = /^([0-9a-f]{64}) [ *](.+)$/.exec(line.trim())
    if (m && m[2] === name) return m[1]
  }
  throw new Error(`No sum for ${name} in SHA256SUMS`)
}

/** The PKGBUILD text for version `version`, with the three sum arrays filled. */
export function fillPkgbuild(template, version, sums, licenseSum) {
  if (!/^\d+(\.\d+)*$/.test(version))
    throw new Error(`The AUR needs a stable version, not ${version}`)
  const lines = {
    sha256sums: licenseSum,
    sha256sums_x86_64: sumOf(sums, `OpenRobin-${version}-x86_64.AppImage`),
    sha256sums_aarch64: sumOf(sums, `OpenRobin-${version}-arm64.AppImage`)
  }
  let out = template
    .replace(/^pkgver=.*$/m, `pkgver=${version}`)
    .replace(/^pkgrel=.*$/m, 'pkgrel=1')
  for (const [name, sum] of Object.entries(lines)) {
    const re = new RegExp(`^${name}=\\(.*\\)$`, 'm')
    if (!re.test(out)) throw new Error(`The template has no ${name} line`)
    out = out.replace(re, `${name}=('${sum}')`)
  }
  return out
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [tag, sumsFile, licenseFile, outFile] = process.argv.slice(2)
  if (!outFile)
    throw new Error('Usage: node scripts/aur-pkgbuild.mjs <tag> <SHA256SUMS> <LICENSE> <output>')
  const template = await readFile(join(here, '..', 'packaging', 'aur', 'PKGBUILD'), 'utf8')
  const licenseSum = createHash('sha256')
    .update(await readFile(licenseFile))
    .digest('hex')
  const text = fillPkgbuild(
    template,
    tag.replace(/^v/, ''),
    await readFile(sumsFile, 'utf8'),
    licenseSum
  )
  await writeFile(outFile, text)
  console.log(`PKGBUILD for ${tag} in ${outFile}`)
}
