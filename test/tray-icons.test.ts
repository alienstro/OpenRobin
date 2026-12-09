/** The tray pictures: the whole robin fills the canvas (issue #50, ADR 0011). */
import { readFileSync } from 'node:fs'
import { inflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'

type Png = { width: number; height: number; rgba: Uint8Array }

/** Decode an 8-bit RGBA, non-interlaced PNG: the only form that scripts/make-app-icon.py writes. */
function readPng(path: string): Png {
  const buf = readFileSync(path)
  let pos = 8
  let width = 0
  let height = 0
  const idat: Buffer[] = []
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos)
    const type = buf.toString('latin1', pos + 4, pos + 8)
    const data = buf.subarray(pos + 8, pos + 8 + len)
    if (type === 'IHDR') {
      width = data.readUInt32BE(0)
      height = data.readUInt32BE(4)
      expect([data[8], data[9], data[12]], `${path}: 8-bit RGBA, not interlaced`).toEqual([8, 6, 0])
    }
    if (type === 'IDAT') idat.push(data)
    pos += len + 12
  }
  const raw = inflateSync(Buffer.concat(idat))
  const stride = width * 4
  const rgba = new Uint8Array(stride * height)
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]
    for (let x = 0; x < stride; x++) {
      const v = raw[y * (stride + 1) + 1 + x]
      const a = x >= 4 ? rgba[y * stride + x - 4] : 0
      const b = y > 0 ? rgba[(y - 1) * stride + x] : 0
      const c = x >= 4 && y > 0 ? rgba[(y - 1) * stride + x - 4] : 0
      const p = a + b - c
      const paeth =
        Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c)
          ? a
          : Math.abs(p - b) <= Math.abs(p - c)
            ? b
            : c
      const pred = [0, a, b, (a + b) >> 1, paeth][filter]
      rgba[y * stride + x] = (v + pred) & 0xff
    }
  }
  return { width, height, rgba }
}

/** The box of the pixels that are more than faint (alpha > 32), and the count of those pixels. */
function inked({ width, height, rgba }: Png): { w: number; h: number; count: number } {
  let [x0, y0, x1, y1, count] = [width, height, -1, -1, 0]
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (rgba[(y * width + x) * 4 + 3] > 32) {
        ;[x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)]
        count++
      }
  return { w: x1 - x0 + 1, h: y1 - y0 + 1, count }
}

const RES = 'resources'

describe('the macOS menu bar template images', () => {
  for (const [file, size] of [
    ['trayTemplate.png', 18],
    ['trayTemplate@2x.png', 36]
  ] as const) {
    const png = readPng(`${RES}/${file}`)

    it(`${file} is ${size} px and black with alpha only, so macOS can tint it`, () => {
      expect([png.width, png.height]).toEqual([size, size])
      for (let i = 0; i < png.rgba.length; i += 4)
        if (png.rgba[i + 3] > 0) expect([...png.rgba.subarray(i, i + 3)]).toEqual([0, 0, 0])
    })

    it(`${file}: the robin fills the icon height`, () => {
      expect(Math.max(inked(png).w, inked(png).h)).toBeGreaterThanOrEqual(size - 1)
    })

    it(`${file}: the robin is line art, not a filled blob`, () => {
      const { w, h, count } = inked(png)
      expect(count / (w * h)).toBeLessThan(0.6)
    })
  }
})

describe('the Linux tray and drag picture', () => {
  it('tray.png: the robin fills the 64 px icon', () => {
    const png = readPng(`${RES}/tray.png`)
    expect([png.width, png.height]).toEqual([64, 64])
    expect(Math.max(inked(png).w, inked(png).h)).toBeGreaterThanOrEqual(60)
  })
})
