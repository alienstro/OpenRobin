import { createRequire } from 'node:module'
import { join } from 'node:path'
import { directSite } from '../shared/agent-command'
import type { MicResult } from '../shared/ipc'
import { encodeWav, peakLevel } from '../shared/wav'

interface Stream {
  acceptWaveform(input: { sampleRate: number; samples: Float32Array }): void
}
interface Spotter {
  createStream(): Stream
  isReady(stream: Stream): boolean
  decode(stream: Stream): void
  getResult(stream: Stream): { keyword: string }
}

export function createDetector(folder: string, mode: 'wake' | 'stop' = 'wake') {
  const stop = mode === 'stop'
  const { KeywordSpotter } = createRequire(import.meta.url)('sherpa-onnx-node') as {
    KeywordSpotter: new (options: object) => Spotter
  }
  const model = new KeywordSpotter({
    featConfig: { sampleRate: 16000, featureDim: 80 },
    modelConfig: {
      transducer: {
        encoder: join(folder, 'encoder.onnx'),
        decoder: join(folder, 'decoder.onnx'),
        joiner: join(folder, 'joiner.onnx')
      },
      tokens: join(folder, 'tokens.txt'),
      numThreads: 1,
      provider: 'cpu'
    },
    keywordsFile: join(folder, stop ? 'stop.txt' : 'keywords.txt'),
    keywordsScore: stop ? 1.5 : 2,
    keywordsThreshold: stop ? 0.25 : 0.12,
    numTrailingBlanks: 1
  })
  let stream = model.createStream()
  return (samples: Float32Array | null): boolean => {
    if (!samples) {
      stream = model.createStream()
      return false
    }
    stream.acceptWaveform({ sampleRate: 16000, samples })
    while (model.isReady(stream)) {
      model.decode(stream)
      if (model.getResult(stream).keyword === (stop ? 'STOP' : 'ROBIN')) {
        return true
      }
    }
    return false
  }
}

// ADR 0025. A transcript can label a tone or the chime, such as "[calm]" or "[beep]".
const dropLabels = (text: string) => text.trim().replace(/^(?:\[[^\]\r\n]{1,80}\]\s*)+/u, '')

export function wakeCommand(transcript: string) {
  // ADR 0022. A transcript can wrap the whole utterance in quotes or a stage direction.
  const spoken = dropLabels(transcript)
  const unquoted = spoken.replace(/^["“]([\s\S]+)["”]$/u, '$1')
  const match = /^(?:hey[\s,.!]+)?(?:robin|robyn|robbin)[\s,.:!?…—-]+([\s\S]+)$/i.exec(
    unquoted.trim()
  )
  const request = match && dropLabels(match[1])
  if (!request || !/[\p{L}\p{N}]/u.test(request)) return null
  return classifyRequest(request)
}

function classifyRequest(request: string) {
  const corrected = request
    .replace(/^(?:can|could|would) you (?:please )?/i, '')
    .replace(/^opened\s+/i, 'open ')
  const text = corrected !== request && directSite(corrected) ? corrected : request
  return {
    text,
    task: /^(?:please\s+)?(?:open|launch|search|click|switch|go to|navigate to|start|close|type|scroll|next tab|previous tab)\b/i.test(
      text
    )
  }
}

export type PendingWake = { text: string; expires: number }

// ADR 0025. Only a new wake with an explicit confirmation can release a draft.
export function resolveWake(transcript: string, pending?: PendingWake, now = Date.now()) {
  const command = wakeCommand(transcript)
  if (command) {
    if (/^(?:cancel|stop)[.!?]*$/i.test(command.text)) return { cancelled: true }
    if (!/^confirm[.!?]*$/i.test(command.text)) return command
    return pending && now < pending.expires ? classifyRequest(pending.text) : null
  }
  const text = dropLabels(transcript)
  if (
    text.length > 160 ||
    /\b(?:robin(?:son)?|robyn|robbin)\b/i.test(transcript) ||
    !/[\p{L}\p{N}]/u.test(text) ||
    /[\p{Cc}\p{Cf}[\]]/u.test(text) ||
    /^[\p{P}\s]*(?:confirm|cancel|stop)[\p{P}\s]*$/iu.test(text)
  )
    return null
  return { review: text }
}

interface Vad {
  acceptWaveform(samples: Float32Array): void
  isDetected(): boolean
  isEmpty(): boolean
  pop(): void
  reset(): void
}

export function speechDetector(folder: string) {
  const { Vad } = createRequire(import.meta.url)('sherpa-onnx-node') as {
    Vad: new (options: object, bufferSeconds: number) => Vad
  }
  const detector = new Vad(
    {
      sileroVad: {
        model: join(folder, 'silero_vad.onnx'),
        threshold: 0.38,
        minSilenceDuration: 0.15,
        minSpeechDuration: 0.1,
        maxSpeechDuration: 30,
        windowSize: 512
      },
      sampleRate: 16000,
      numThreads: 1,
      provider: 'cpu'
    },
    64
  )
  return (frame: Float32Array | null): boolean => {
    if (!frame) {
      detector.reset()
      return false
    }
    detector.acceptWaveform(frame)
    while (!detector.isEmpty()) detector.pop()
    return detector.isDetected()
  }
}

// ADR 0022. Each frame contains 64 ms of sound at 16 kHz.
const FRAME_MS = 64
const PAUSE_FRAMES = 25
const WAIT_FRAMES = 94
const MAX_FRAMES = Math.floor(60000 / FRAME_MS)

export class WakeCapture {
  private frames: Float32Array[] = []
  private levels: number[] = []
  private age = 0
  private speech = 0
  private quiet = 0
  active = false

  constructor(private readonly isSpeech: (frame: Float32Array | null) => boolean) {}

  reset(): void {
    if (this.active) this.isSpeech(null)
    this.frames = []
    this.age = this.speech = this.quiet = 0
    this.active = false
  }

  feed(frame: Float32Array, detected: boolean): MicResult | 'cancel' | undefined {
    this.frames.push(frame)
    if (!this.active) {
      if (this.frames.length > 20) this.frames.shift()
      if (!detected) return
      this.active = true
      this.levels.push(peakLevel(this.frames))
      if (this.levels.length > 3) this.levels.shift()
      return
    }
    this.age++
    if (this.isSpeech(frame)) {
      this.speech++
      this.quiet = 0
    } else {
      this.quiet++
      if (this.quiet > 3 && this.speech < 4) this.speech = 0
    }
    if (this.speech < 4) return this.age >= WAIT_FRAMES ? 'cancel' : undefined
    if (this.quiet < PAUSE_FRAMES && this.frames.length < MAX_FRAMES) return
    const peak = peakLevel(this.frames)
    const median = [...this.levels].sort((a, b) => a - b)[Math.floor(this.levels.length / 2)]
    const gain = Math.min(6, 0.9 / Math.max(peak, 0.001), 0.55 / Math.max(median, 0.001))
    if (gain > 1) {
      for (const chunk of this.frames) for (let i = 0; i < chunk.length; i++) chunk[i] *= gain
    }
    return {
      ok: true,
      wav: encodeWav(this.frames, 16000),
      durationMs: this.frames.length * FRAME_MS,
      peak: peakLevel(this.frames)
    }
  }
}
