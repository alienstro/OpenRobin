import { describe, expect, it } from 'vitest'
import {
  CONFIRM_FRAMES,
  ClickWatcher,
  IDLE,
  INSIDE_MS,
  MAX_STEPS,
  REACT_SHARE,
  parsePlan,
  reduce,
  walkIntent,
  type Plan,
  type WalkEvent,
  type WalkState
} from '../src/shared/walkthrough'
import { parseTag, TagStream } from '../src/shared/tags'
import { ReplyParser } from '../src/shared/reply'

const plan: Plan = { title: 'Export a PDF', goals: ['Open File', 'Choose Export', 'Save'] }
const run = (events: WalkEvent[], from: WalkState = IDLE): WalkState => events.reduce(reduce, from)

describe('parsePlan', () => {
  it('reads a title and goals', () => {
    expect(parsePlan('Export a PDF| Open File |Choose Export')).toEqual({
      title: 'Export a PDF',
      goals: ['Open File', 'Choose Export']
    })
  })
  it('caps the plan at 15 steps', () => {
    const body = ['T', ...Array.from({ length: 30 }, (_, i) => `step ${i}`)].join('|')
    expect(parsePlan(body)?.goals).toHaveLength(MAX_STEPS)
  })
  it('refuses a plan with fewer than 2 steps', () => {
    expect(parsePlan('Title|only one')).toBeNull()
    expect(parsePlan('')).toBeNull()
  })
})

describe('state machine', () => {
  it('walks through every step and finishes', () => {
    let s = run([{ type: 'start', plan }])
    expect(s).toEqual({ phase: 'asking', plan, index: 0 })
    s = run([{ type: 'step-ready', caption: 'Open File' }], s)
    expect(s).toMatchObject({ phase: 'showing', index: 0, caption: 'Open File' })
    s = run([{ type: 'next' }, { type: 'step-ready', caption: 'x' }, { type: 'next' }], s)
    expect(s).toMatchObject({ phase: 'asking', index: 2 })
    s = run([{ type: 'step-ready', caption: 'y' }, { type: 'next' }], s)
    expect(s).toEqual({ phase: 'done', reason: 'finished', plan })
  })
  it('ignores events that do not fit', () => {
    expect(run([{ type: 'next' }])).toBe(IDLE)
    const asking = run([{ type: 'start', plan }])
    expect(reduce(asking, { type: 'next' })).toBe(asking)
    const showing = run([{ type: 'step-ready', caption: 'a' }], asking)
    expect(reduce(showing, { type: 'step-ready', caption: 'b' })).toBe(showing)
    expect(reduce(showing, { type: 'skip' })).toBe(showing)
  })
  it('skips a step that is already done', () => {
    const s = run([{ type: 'start', plan }, { type: 'skip' }])
    expect(s).toMatchObject({ phase: 'asking', index: 1 })
  })
  it('stops, finishes and fails from any active state', () => {
    for (const [type, reason] of [
      ['stop', 'stopped'],
      ['finish', 'finished'],
      ['fail', 'failed']
    ] as const) {
      expect(run([{ type: 'start', plan }, { type }])).toMatchObject({ phase: 'done', reason })
      expect(
        run([{ type: 'start', plan }, { type: 'step-ready', caption: 'a' }, { type }])
      ).toMatchObject({ phase: 'done', reason })
    }
  })
  it('does nothing after the end, and can start again', () => {
    const done = run([{ type: 'start', plan }, { type: 'stop' }])
    expect(reduce(done, { type: 'next' })).toBe(done)
    expect(reduce(done, { type: 'start', plan })).toMatchObject({ phase: 'asking', index: 0 })
  })
})

describe('walkIntent', () => {
  it('hears next and stop', () => {
    for (const t of ['Next.', 'next step', 'Okay, next!', "I'm done", 'please continue']) {
      expect(walkIntent(t)).toBe('next')
    }
    for (const t of ['Stop', 'cancel', 'Never mind.', 'stop the walkthrough']) {
      expect(walkIntent(t)).toBe('stop')
    }
  })
  it('leaves questions alone', () => {
    expect(walkIntent('what is next to the save button?')).toBeNull()
    expect(walkIntent('how do I stop the video')).toBeNull()
    expect(walkIntent('')).toBeNull()
  })
})

describe('ClickWatcher', () => {
  const idle = { pointerInside: false, targetGone: false, changed: 0 }
  it('does not advance on a hover glow', () => {
    const w = new ClickWatcher()
    expect(w.sample({ ...idle, pointerInside: true, changed: 0.005 }, 0)).toBe(false)
    expect(w.sample({ ...idle, pointerInside: true, changed: 0.005 }, 1500)).toBe(false)
  })
  it('does not advance on the first reacting frame only', () => {
    const w = new ClickWatcher()
    w.sample({ ...idle, pointerInside: true }, 0)
    expect(w.sample({ ...idle, targetGone: true }, 1500)).toBe(false)
    expect(w.sample(idle, 3000)).toBe(false)
  })
  it('advances when the pointer was on the target and the screen reacted twice', () => {
    const w = new ClickWatcher()
    w.sample({ ...idle, pointerInside: true }, 0)
    let done = false
    for (let i = 1; i <= CONFIRM_FRAMES; i++) {
      done = w.sample({ ...idle, changed: REACT_SHARE }, 1000 + i * 500)
    }
    expect(done).toBe(true)
  })
  it('advances when the target is gone', () => {
    const w = new ClickWatcher()
    w.sample({ ...idle, pointerInside: true }, 0)
    w.sample({ ...idle, targetGone: true }, 500)
    expect(w.sample({ ...idle, targetGone: true }, 1000)).toBe(true)
  })
  it('does not advance when the pointer was never on the target', () => {
    const w = new ClickWatcher()
    w.sample({ ...idle, changed: 0.5 }, 0)
    expect(w.sample({ ...idle, changed: 0.5 }, 500)).toBe(false)
  })
  it('does not advance when the pointer left long ago', () => {
    const w = new ClickWatcher()
    w.sample({ ...idle, pointerInside: true }, 0)
    w.sample({ ...idle, changed: 0.5 }, INSIDE_MS + 1000)
    expect(w.sample({ ...idle, changed: 0.5 }, INSIDE_MS + 1500)).toBe(false)
  })
  it('takes a real click only inside the target', () => {
    const w = new ClickWatcher()
    expect(w.click(true)).toBe(true)
    expect(w.click(false)).toBe(false)
  })
})

describe('walkthrough tags', () => {
  const feed = (text: string): ReplyParser => {
    const p = new ReplyParser()
    p.push(text)
    p.end()
    return p
  }
  it('parses a plan tag, longer than the normal tag limit', () => {
    const goals = Array.from({ length: 15 }, (_, i) => `Do the step number ${i} now please`)
    const body = `Big task|${goals.join('|')}`
    const segs = new TagStream().push(`[WALKTHROUGH:${body}]`)
    expect(segs).toHaveLength(1)
    const t = segs[0]
    expect(t?.type === 'tag' && t.tag.kind === 'walkthrough' && t.tag.goals).toHaveLength(15)
  })
  it('keeps the plan out of the speech', () => {
    const p = feed("Let's do it together. [WALKTHROUGH:Export|Open File|Save it]")
    expect(p.spoken).toBe("Let's do it together.")
    expect(p.plan).toEqual({ title: 'Export', goals: ['Open File', 'Save it'] })
  })
  it('drops a bad plan and takes only the first good one', () => {
    expect(feed('Hi there friend. [WALKTHROUGH:Only title]').plan).toBeNull()
    const p = feed('Go on now please. [WALKTHROUGH:A|b|c][WALKTHROUGH:Z|y|x]')
    expect(p.plan?.title).toBe('A')
  })
  it('reads skip and finish and never speaks them', () => {
    const skip = feed('[SKIP:already open]')
    expect(skip.skip).toBe(true)
    expect(skip.spoken).toBe('')
    const fin = feed('All done, nice work. [FINISH:saved]')
    expect(fin.allDone).toBe(true)
    expect(fin.spoken).toBe('All done, nice work.')
  })
  it('collects remembered preferences, apart from the speech', () => {
    const p = feed('Okay, I will keep it short. [REMEMBER:answer length: short]')
    expect(p.remembered).toEqual(['answer length: short'])
    expect(p.spoken).toBe('Okay, I will keep it short.')
    expect(parseTag('REMEMBER', '  ')).toBeNull()
  })
})
