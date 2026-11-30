import { describe, expect, it } from 'vitest'
import { SpeechSession } from '../src/main/speech'
import type { ClipMessage } from '../src/shared/ipc'
import type { SpokenUnit } from '../src/shared/reply'

const unit = (text: string, n = 0): SpokenUnit => ({
  text,
  tags: n ? [{ kind: 'ring', x: n, y: n, label: null, screen: null }] : []
})

/** A fake overlay: it plays each clip at once and reports started and ended. */
function setup(speak: (t: string) => Promise<Uint8Array>) {
  const ctl = new AbortController()
  const log: string[] = []
  const clips: ClipMessage[] = []
  const session: SpeechSession = new SpeechSession({
    run: 7,
    speak: (t) => speak(t),
    signal: ctl.signal,
    send: (c) => {
      clips.push(c)
      queueMicrotask(() => {
        session.handle({ run: 7, id: c.id, type: 'started' })
        session.handle({ run: 7, id: c.id, type: 'ended' })
      })
    },
    onStart: (u, i) => log.push(`start ${i} ${u.text}`)
  })
  return { session, ctl, log, clips }
}

describe('SpeechSession', () => {
  it('sends clips in order and starts units in order, even when voices finish out of order', async () => {
    const delays: Record<string, number> = { one: 40, two: 5, three: 1 }
    const { session, log, clips } = setup(
      (t) => new Promise((r) => setTimeout(() => r(new Uint8Array([t.length])), delays[t] ?? 0))
    )
    for (const t of ['one', 'two', 'three']) session.enqueue(unit(t))
    session.finish()
    expect(await session.done).toEqual({ problem: null })
    expect(clips.map((c) => c.id)).toEqual([0, 1, 2])
    expect(log).toEqual(['start 0 one', 'start 1 two', 'start 2 three'])
  })

  it('starts the voice of the next sentence before the first one has ended', async () => {
    const asked: string[] = []
    const { session } = setup(async (t) => {
      asked.push(t)
      return new Uint8Array(1)
    })
    session.enqueue(unit('a'))
    session.enqueue(unit('b'))
    session.enqueue(unit('c'))
    expect(asked).toEqual(['a', 'b']) // concurrency 2: the third waits for a free slot
    session.finish()
    await session.done
    expect(asked).toEqual(['a', 'b', 'c'])
  })

  it('goes on without a voice after a failure, and still runs every unit', async () => {
    let calls = 0
    const { session, log, clips } = setup(async () => {
      calls++
      throw new Error('No credits')
    })
    session.enqueue(unit('first sentence'))
    session.enqueue(unit('second sentence'))
    session.finish()
    const r = await session.done
    expect(r.problem).toBe('No credits')
    expect(log).toHaveLength(2)
    expect(clips.every((c) => c.mp3 === null && c.silentMs > 0)).toBe(true)
    expect(calls).toBeLessThanOrEqual(2)
  })

  it('treats a unit without text as an instant silent clip', async () => {
    const { session, log, clips } = setup(async () => new Uint8Array(1))
    session.enqueue({ text: '', tags: unit('', 1).tags })
    session.finish()
    await session.done
    expect(clips[0]).toMatchObject({ mp3: null, silentMs: 0 })
    expect(log).toEqual(['start 0 '])
  })

  it('ignores events of another answer', async () => {
    const { session, log } = setup(async () => new Uint8Array(1))
    session.enqueue(unit('x'))
    session.handle({ run: 6, id: 0, type: 'started' })
    expect(log).toEqual([])
    session.finish()
    await session.done
  })

  it('stops at once when the answer is cancelled', async () => {
    const { session, ctl, clips } = setup(() => new Promise(() => undefined))
    session.enqueue(unit('never'))
    ctl.abort()
    await session.done
    expect(clips).toHaveLength(0)
  })

  it('reports a clip that never ends', async () => {
    const ctl = new AbortController()
    const s = new SpeechSession({
      run: 1,
      speak: async () => new Uint8Array(1),
      signal: ctl.signal,
      send: () => undefined,
      onStart: () => undefined,
      clipTimeoutMs: 20
    })
    s.enqueue(unit('x'))
    s.finish()
    expect((await s.done).problem).toContain('took too long')
  })
})
