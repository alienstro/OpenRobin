import { describe, expect, it } from 'vitest'
import { TagStream, parseTag, type Segment } from '../src/shared/tags'

/** Feed the chunks and return the joined segments. */
function run(chunks: string[]): Segment[] {
  const s = new TagStream()
  const out: Segment[] = []
  const add = (segs: Segment[]): void => {
    for (const seg of segs) {
      const prev = out[out.length - 1]
      if (seg.type === 'text' && prev?.type === 'text') prev.text += seg.text
      else out.push(seg)
    }
  }
  for (const c of chunks) add(s.push(c))
  add(s.end())
  return out
}

describe('parseTag', () => {
  it('parses a point with label and screen', () => {
    expect(parseTag('POINT', '120,340:Save button:screen2')).toEqual({
      kind: 'point',
      x: 120,
      y: 340,
      label: 'Save button',
      screen: 2
    })
  })

  it('makes label and screen optional', () => {
    expect(parseTag('POINT', '1,2')).toMatchObject({ label: null, screen: null })
    expect(parseTag('POINT', '1,2:screen3')).toMatchObject({ label: null, screen: 3 })
    expect(parseTag('RING', '1,2:Here')).toMatchObject({
      kind: 'ring',
      label: 'Here',
      screen: null
    })
    expect(parseTag('POINT', '1,2::screen2')).toMatchObject({ label: null, screen: 2 })
  })

  it('keeps a colon inside the label and accepts decimals and negatives', () => {
    expect(parseTag('POINT', '1.5,-2:Step 1: open:Screen1')).toMatchObject({
      x: 1.5,
      y: -2,
      label: 'Step 1: open',
      screen: 1
    })
  })

  it('parses box, arrow and line', () => {
    expect(parseTag('BOX', '10,20,300,40:Name field')).toEqual({
      kind: 'box',
      x: 10,
      y: 20,
      w: 300,
      h: 40,
      label: 'Name field',
      screen: null
    })
    expect(parseTag('ARROW', '0,0,50,60:from here:screen2')).toMatchObject({
      kind: 'arrow',
      x2: 50,
      y2: 60,
      screen: 2
    })
    expect(parseTag('LINE', '0,0,50,60')).toMatchObject({ kind: 'line' })
  })

  it('rejects the wrong number of coordinates and junk', () => {
    expect(parseTag('POINT', '1,2,3')).toBeNull()
    expect(parseTag('BOX', '1,2')).toBeNull()
    expect(parseTag('POINT', 'none')).toBeNull()
    expect(parseTag('POINT', 'a,b')).toBeNull()
    expect(parseTag('SUGGEST', '   ')).toBeNull()
  })

  it('cuts a long label and a long suggestion', () => {
    const t = parseTag('POINT', `1,2:${'x'.repeat(100)}`)
    expect(t && 'label' in t && t.label?.length).toBe(40)
    const s = parseTag('SUGGEST', 'q'.repeat(200))
    expect(s && s.kind === 'suggest' && s.text.length).toBe(80)
  })

  it('keeps colons in a suggestion', () => {
    expect(parseTag('SUGGEST', 'What does this do: the top bar?')).toEqual({
      kind: 'suggest',
      text: 'What does this do: the top bar?'
    })
  })
})

describe('TagStream', () => {
  it('passes plain text through at once', () => {
    expect(new TagStream().push('Hello there')).toEqual([{ type: 'text', text: 'Hello there' }])
  })

  it('finds a tag inside a text', () => {
    expect(run(['Click Save [POINT:10,20:Save] now.'])).toEqual([
      { type: 'text', text: 'Click Save ' },
      { type: 'tag', tag: { kind: 'point', x: 10, y: 20, label: 'Save', screen: null } },
      { type: 'text', text: ' now.' }
    ])
  })

  it('holds a tag that a chunk cuts in two, at every cut position', () => {
    const text = 'Go [POINT:10,20:Save:screen2] on.'
    for (let i = 1; i < text.length; i++) {
      const out = run([text.slice(0, i), text.slice(i)])
      const tags = out.filter((s) => s.type === 'tag')
      expect(tags, `cut at ${i}`).toHaveLength(1)
      const spoken = out.map((s) => (s.type === 'text' ? s.text : '')).join('')
      expect(spoken, `cut at ${i}`).toBe('Go  on.')
    }
  })

  it('does not hold back a bracket that cannot be a tag', () => {
    const s = new TagStream()
    expect(s.push('press [Enter')).toEqual([{ type: 'text', text: 'press ' + '[Enter' }])
    expect(run(['press [Enter] now'])).toEqual([{ type: 'text', text: 'press [Enter] now' }])
  })

  it('holds a bracket only while it can still become a tag', () => {
    const s = new TagStream()
    expect(s.push('a [PO')).toEqual([{ type: 'text', text: 'a ' }])
    expect(s.push('INT:1,2]')).toMatchObject([{ type: 'tag' }])
    const t = new TagStream()
    expect(t.push('a [PX')).toEqual([{ type: 'text', text: 'a [PX' }])
  })

  it('reads tag names without regard to case', () => {
    expect(run(['[point:1,2]'])).toMatchObject([{ type: 'tag', tag: { kind: 'point' } }])
  })

  it('drops a malformed tag instead of speaking it', () => {
    expect(run(['A [POINT:oops] b'])).toEqual([{ type: 'text', text: 'A  b' }])
  })

  it('drops a tag that never closes at the end of the stream', () => {
    expect(run(['Done. [POINT:10,2'])).toEqual([{ type: 'text', text: 'Done. ' }])
  })

  it('speaks a partial name at the end of the stream', () => {
    expect(run(['Done [PO'])).toEqual([{ type: 'text', text: 'Done [PO' }])
  })

  it('turns an over-long open tag back into text', () => {
    const long = `[POINT:${'1'.repeat(300)}`
    const out = run([long, ' end'])
    expect(out.every((s) => s.type === 'text')).toBe(true)
  })

  it('returns several tags in order', () => {
    const kinds = run(['[RING:1,2][BOX:1,2,3,4] and [ARROW:1,2,3,4]'])
      .filter((s) => s.type === 'tag')
      .map((s) => (s.type === 'tag' ? s.tag.kind : ''))
    expect(kinds).toEqual(['ring', 'box', 'arrow'])
  })
})
