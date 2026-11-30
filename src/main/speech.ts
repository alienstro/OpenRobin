/**
 * Speaks the units of one answer in order. It asks for the voice of each sentence while an
 * earlier one still plays, sends the clips to the overlay, and tells the caller when the voice
 * reaches each sentence. It has no Electron imports, so the unit tests can run it.
 */
import type { ClipEvent, ClipMessage } from '../shared/ipc'
import type { SpokenUnit } from '../shared/reply'

export interface SpeechOptions {
  /** Id of the answer. Events of an older answer are ignored. */
  run: number
  /** Ask the voice model for the mp3 of one sentence. */
  speak: (text: string, signal: AbortSignal) => Promise<Uint8Array>
  /** Send a clip to the overlay. */
  send: (clip: ClipMessage) => void
  /** The voice starts this unit now. Run its tags here. */
  onStart: (unit: SpokenUnit, index: number) => void
  signal: AbortSignal
  /** Voice requests that can run at the same time. */
  concurrency?: number
  /** An mp3 clip that does not end in this time counts as failed. */
  clipTimeoutMs?: number
}

export interface SpeechResult {
  /** The first problem with the voice, or null. */
  problem: string | null
}

/** How long a sentence takes when it has no voice, in ms. */
export function silentMs(text: string): number {
  return text ? Math.min(8000, 400 + text.length * 60) : 0
}

export class SpeechSession {
  private readonly units: SpokenUnit[] = []
  private ended = 0
  private finished = false
  private problem: string | null = null
  private voiceOff = false
  private inflight = 0
  private readonly waiting: Array<() => void> = []
  private chain: Promise<void> = Promise.resolve()
  private readonly started = new Set<number>()
  private readonly watchdogs = new Map<number, NodeJS.Timeout>()
  private resolveDone: (r: SpeechResult) => void = () => undefined
  /** Resolves when every unit has ended, or when the answer is cancelled. */
  readonly done = new Promise<SpeechResult>((r) => (this.resolveDone = r))

  constructor(private readonly o: SpeechOptions) {
    o.signal.addEventListener('abort', () => this.stop(), { once: true })
  }

  /** Add the next sentence. The voice request starts at once. */
  enqueue(unit: SpokenUnit): void {
    const index = this.units.push(unit) - 1
    const audio = unit.text ? this.fetchVoice(unit.text) : Promise.resolve(null)
    this.chain = this.chain.then(async () => {
      const mp3 = await audio
      if (this.o.signal.aborted) return
      this.o.send({ run: this.o.run, id: index, mp3, silentMs: mp3 ? 0 : silentMs(unit.text) })
      this.watch(index, mp3 ? (this.o.clipTimeoutMs ?? 90_000) : silentMs(unit.text) + 5000)
    })
  }

  /** No more sentences come. */
  finish(): void {
    this.finished = true
    this.check()
  }

  /** Feed an event of the overlay. */
  handle(e: ClipEvent): void {
    if (e.run !== this.o.run || e.id >= this.units.length) return
    if (e.type === 'started') return this.start(e.id)
    this.start(e.id)
    this.end(e.id, e.error)
  }

  private start(id: number): void {
    if (this.started.has(id)) return
    this.started.add(id)
    this.o.onStart(this.units[id] as SpokenUnit, id)
  }

  private end(id: number, error?: string): void {
    const w = this.watchdogs.get(id)
    if (!w) return // already ended
    clearTimeout(w)
    this.watchdogs.delete(id)
    if (error && !this.problem) this.problem = error
    this.ended++
    this.check()
  }

  private watch(id: number, ms: number): void {
    this.watchdogs.set(
      id,
      setTimeout(
        () =>
          this.handle({
            run: this.o.run,
            id,
            type: 'ended',
            error: "Couldn't play the voice: it took too long."
          }),
        ms
      )
    )
  }

  private check(): void {
    if (this.finished && this.ended >= this.units.length) this.stop()
  }

  private stop(): void {
    for (const w of this.watchdogs.values()) clearTimeout(w)
    this.watchdogs.clear()
    this.resolveDone({ problem: this.problem })
  }

  private async fetchVoice(text: string): Promise<Uint8Array | null> {
    if (this.voiceOff) return null
    if (this.inflight >= (this.o.concurrency ?? 2)) {
      await new Promise<void>((resolve) => this.waiting.push(resolve))
    }
    if (this.voiceOff || this.o.signal.aborted) {
      this.release()
      return null
    }
    this.inflight++
    try {
      return await this.o.speak(text, this.o.signal)
    } catch (e) {
      if (!this.o.signal.aborted) {
        // After one failure the next sentences go without a voice. The same error would repeat.
        this.voiceOff = true
        this.problem ??= (e as Error).message
      }
      return null
    } finally {
      this.inflight--
      this.release()
    }
  }

  private release(): void {
    this.waiting.shift()?.()
  }
}
