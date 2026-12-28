import { encodeWav, peakLevel } from '../shared/wav'
import type { MicResult } from '../shared/ipc'
import { t } from './i18n'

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
  private generation = 0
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

  async monitor(send: (frame: Float32Array) => void): Promise<void> {
    this.cleanup()
    await this.open(send)
  }

  chime(): void {
    const ctx = this.ctx
    if (!ctx) return
    const tone = ctx.createOscillator()
    const gain = ctx.createGain()
    const now = ctx.currentTime
    tone.frequency.value = 880
    gain.gain.setValueAtTime(0, now)
    gain.gain.linearRampToValueAtTime(0.07, now + 0.008)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09)
    tone.connect(gain).connect(ctx.destination)
    tone.start()
    tone.stop(now + 0.1)
  }

  private async open(send?: (frame: Float32Array) => void): Promise<void> {
    const generation = this.generation
    const stream = await navigator.mediaDevices
      .getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true }
      })
      .catch((error: unknown) => {
        if (generation === this.generation) throw error
        return null
      })
    if (!stream) return
    if (generation !== this.generation) {
      stream.getTracks().forEach((track) => track.stop())
      return
    }
    this.stream = stream
    const ctx = new AudioContext({ sampleRate: SAMPLE_RATE })
    this.ctx = ctx
    const source = ctx.createMediaStreamSource(stream)
    // ScriptProcessor is deprecated but dependency-free and fine for a 1024-frame tap.
    const proc = ctx.createScriptProcessor(1024, 1, 1)
    proc.onaudioprocess = (e): void => {
      const data = new Float32Array(e.inputBuffer.getChannelData(0))
      if (generation !== this.generation) return
      if (send) return send(data)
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
    if (wall < 0) return { ok: false, error: t('mic.notStarted') }
    return { ok: true, wav: encodeWav(chunks, SAMPLE_RATE), durationMs, peak: peakLevel(chunks) }
  }

  cancel(): void {
    this.cleanup()
    this.onLevel(0)
  }

  private cleanup(): void {
    this.generation++
    this.stream?.getTracks().forEach((t) => t.stop())
    void this.ctx?.close().catch(() => undefined)
    this.stream = null
    this.ctx = null
    this.ready = null
  }
}

export function micErrorMessage(e: unknown): string {
  const name = (e as { name?: string })?.name
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return t('mic.denied')
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return t('mic.notFound')
  }
  return t('mic.openFailed', { detail: String((e as Error)?.message ?? e) })
}

/**
 * Plays a queue of clips one after the other with no gap. One AudioContext schedules each clip
 * to start when the one before it ends. A clip without audio (the voice failed) waits for
 * `silentMs`, so the caption and the tags keep their order.
 */
export class ClipPlayer {
  private ctx: AudioContext | null = null
  /** Context time when the last scheduled clip ends. */
  private tail = 0
  private idleTimer?: number
  private pending = 0
  /** Decoding is async: this chain keeps the clips in order. */
  private chain: Promise<void> = Promise.resolve()
  private generation = 0
  private timers = new Set<number>()
  private sources = new Set<AudioBufferSourceNode>()

  constructor(
    private readonly onEvent: (e: { id: number; type: 'started' | 'ended'; error?: string }) => void
  ) {}

  /** Open the audio output now, so the first clip has no start-up delay. */
  warm(): void {
    this.output()
    if (!this.pending) this.closeWhenIdle()
  }

  private output(): AudioContext {
    window.clearTimeout(this.idleTimer)
    const ctx = (this.ctx ??= new AudioContext())
    if (ctx.state === 'suspended') void ctx.resume()
    return ctx
  }

  private closeWhenIdle(): void {
    window.clearTimeout(this.idleTimer)
    if (!this.ctx) return
    this.idleTimer = window.setTimeout(() => {
      void this.ctx?.close().catch(() => undefined)
      this.ctx = null
      this.tail = 0
    }, 15000)
  }

  enqueue(id: number, mp3: Uint8Array | null, silentMs: number): void {
    const gen = this.generation
    const ctx = this.output()
    this.pending++
    this.chain = this.chain.then(async () => {
      if (gen !== this.generation) return
      let buffer: AudioBuffer | null = null
      let error: string | undefined
      if (mp3) {
        try {
          const copy = mp3.buffer.slice(mp3.byteOffset, mp3.byteOffset + mp3.byteLength)
          buffer = await ctx.decodeAudioData(copy as ArrayBuffer)
        } catch (e) {
          error = t('mic.playFailed', { detail: (e as Error).message })
        }
        if (gen !== this.generation) return
      }
      const startAt = Math.max(ctx.currentTime, this.tail)
      const length = buffer ? buffer.duration : error ? 0 : silentMs / 1000
      this.tail = startAt + length
      if (buffer) {
        const source = ctx.createBufferSource()
        source.buffer = buffer
        source.connect(ctx.destination)
        source.onended = () => this.sources.delete(source)
        source.start(startAt)
        this.sources.add(source)
      }
      this.at(gen, startAt, () => this.onEvent({ id, type: 'started' }))
      this.at(gen, startAt + length, () => {
        if (--this.pending === 0) this.closeWhenIdle()
        this.onEvent({ id, type: 'ended', error })
      })
    })
  }

  /** Run `fn` when the context clock reaches `time`. */
  private at(gen: number, time: number, fn: () => void): void {
    const ms = Math.max(0, (time - (this.ctx?.currentTime ?? 0)) * 1000)
    const t = window.setTimeout(() => {
      this.timers.delete(t)
      if (gen === this.generation) fn()
    }, ms)
    this.timers.add(t)
  }

  /** Stop now and drop every queued clip. */
  stop(): void {
    this.generation++
    this.timers.forEach((t) => window.clearTimeout(t))
    this.timers.clear()
    for (const s of this.sources) {
      try {
        s.stop()
      } catch {
        /* already stopped */
      }
    }
    this.sources.clear()
    this.pending = 0
    this.closeWhenIdle()
    this.tail = 0
    this.chain = Promise.resolve()
  }
}
