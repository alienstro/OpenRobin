import { encodeWav, peakLevel } from '../shared/wav'
import type { MicResult } from '../shared/ipc'

const SAMPLE_RATE = 16000
/** Cap one recording so a stuck key can't upload minutes of audio. */
const MAX_SECONDS = 60

/** Microphone recorder: 16 kHz mono PCM, encoded as WAV on stop. */
export class Recorder {
  private ctx: AudioContext | null = null
  private stream: MediaStream | null = null
  private chunks: Float32Array[] = []
  private samples = 0
  private startedAt = 0
  private ready: Promise<void> | null = null

  constructor(private readonly onLevel: (rms: number) => void) {}

  start(): void {
    this.cleanup()
    this.chunks = []
    this.samples = 0
    this.ready = this.open()
    // Swallow here; stop() reports the error to main.
    this.ready.catch(() => undefined)
  }

  private async open(): Promise<void> {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true }
    })
    const ctx = new AudioContext({ sampleRate: SAMPLE_RATE })
    this.stream = stream
    this.ctx = ctx
    const source = ctx.createMediaStreamSource(stream)
    // ScriptProcessor is deprecated but dependency-free and fine for a 1024-frame tap.
    const proc = ctx.createScriptProcessor(1024, 1, 1)
    proc.onaudioprocess = (e): void => {
      const data = new Float32Array(e.inputBuffer.getChannelData(0))
      if (this.samples < MAX_SECONDS * SAMPLE_RATE) {
        this.chunks.push(data)
        this.samples += data.length
      }
      let sum = 0
      for (let i = 0; i < data.length; i++) sum += (data[i] ?? 0) ** 2
      this.onLevel(Math.sqrt(sum / data.length))
    }
    source.connect(proc)
    proc.connect(ctx.destination) // never written to: output stays silent
    this.startedAt = performance.now()
  }

  async stop(): Promise<MicResult> {
    try {
      await this.ready
    } catch (e) {
      this.cleanup()
      return { ok: false, error: micErrorMessage(e) }
    }
    const durationMs = Math.round((this.samples / SAMPLE_RATE) * 1000)
    const wall = performance.now() - this.startedAt
    const chunks = this.chunks
    this.cleanup()
    this.onLevel(0)
    if (wall < 0) return { ok: false, error: 'Recorder was not started.' }
    return { ok: true, wav: encodeWav(chunks, SAMPLE_RATE), durationMs, peak: peakLevel(chunks) }
  }

  cancel(): void {
    this.cleanup()
    this.onLevel(0)
  }

  private cleanup(): void {
    this.stream?.getTracks().forEach((t) => t.stop())
    void this.ctx?.close().catch(() => undefined)
    this.stream = null
    this.ctx = null
    this.ready = null
  }
}

function micErrorMessage(e: unknown): string {
  const name = (e as { name?: string })?.name
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Microphone access was denied. Allow it in your system settings.'
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return 'No microphone found. Plug one in and try again.'
  }
  return `Couldn't open the microphone: ${(e as Error)?.message ?? e}`
}

/** Play mp3 bytes; resolves when finished. `stop()` ends it early. */
export class Player {
  private ctx: AudioContext | null = null
  private source: AudioBufferSourceNode | null = null

  async play(mp3: Uint8Array): Promise<void> {
    this.stop()
    const ctx = new AudioContext()
    this.ctx = ctx
    const decoded = await ctx.decodeAudioData(
      mp3.buffer.slice(mp3.byteOffset, mp3.byteOffset + mp3.byteLength) as ArrayBuffer
    )
    const source = ctx.createBufferSource()
    source.buffer = decoded
    source.connect(ctx.destination)
    this.source = source
    await new Promise<void>((resolve) => {
      source.onended = (): void => resolve()
      source.start()
    })
  }

  stop(): void {
    try {
      this.source?.stop()
    } catch {
      /* already stopped */
    }
    void this.ctx?.close().catch(() => undefined)
    this.source = null
    this.ctx = null
  }
}
