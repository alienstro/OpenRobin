/** Encode mono float samples (-1..1) as a 16-bit PCM WAV file. Pure, used by the mic recorder. */
export function encodeWav(chunks: Float32Array[], sampleRate: number): Uint8Array {
  const total = chunks.reduce((n, c) => n + c.length, 0)
  const buf = new ArrayBuffer(44 + total * 2)
  const v = new DataView(buf)
  const str = (off: number, s: string): void => {
    for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i))
  }
  str(0, 'RIFF')
  v.setUint32(4, 36 + total * 2, true)
  str(8, 'WAVE')
  str(12, 'fmt ')
  v.setUint32(16, 16, true) // PCM chunk size
  v.setUint16(20, 1, true) // PCM
  v.setUint16(22, 1, true) // mono
  v.setUint32(24, sampleRate, true)
  v.setUint32(28, sampleRate * 2, true) // byte rate
  v.setUint16(32, 2, true) // block align
  v.setUint16(34, 16, true) // bits per sample
  str(36, 'data')
  v.setUint32(40, total * 2, true)
  let off = 44
  for (const c of chunks) {
    for (let i = 0; i < c.length; i++, off += 2) {
      const s = Math.max(-1, Math.min(1, c[i] ?? 0))
      v.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7fff, true)
    }
  }
  return new Uint8Array(buf)
}

/** Largest absolute sample across chunks (0..1): used to detect a silent microphone. */
export function peakLevel(chunks: Float32Array[]): number {
  let peak = 0
  for (const c of chunks)
    for (let i = 0; i < c.length; i++) peak = Math.max(peak, Math.abs(c[i] ?? 0))
  return peak
}
