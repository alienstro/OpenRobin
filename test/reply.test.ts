import { describe, expect, it } from 'vitest'
import { ReplyParser, type SpokenUnit } from '../src/shared/reply'

function run(chunks: string[]): { units: SpokenUnit[]; parser: ReplyParser } {
  const parser = new ReplyParser()
  const units: SpokenUnit[] = []
  for (const c of chunks) units.push(...parser.push(c))
  units.push(...parser.end())
  return { units, parser }
}
const texts = (u: SpokenUnit[]): string[] => u.map((x) => x.text)

describe('ReplyParser sentences', () => {
  it('splits at a full stop followed by a space', () => {
    const { units } = run(['Open the File menu at the top. Then choose Save As from the list.'])
    expect(texts(units)).toEqual([
      'Open the File menu at the top.',
      'Then choose Save As from the list.'
    ])
  })

  it('gives the same sentences for any chunk size', () => {
    const text = 'Open the File menu at the top. Then choose Save As! Is that clear enough? Yes.'
    const whole = texts(run([text]).units)
    for (const size of [1, 2, 3, 7, 13]) {
      const chunks = text.match(new RegExp(`.{1,${size}}`, 'gs')) ?? []
      expect(texts(run(chunks).units), `size ${size}`).toEqual(whole)
    }
  })

  it('does not split a number or an abbreviation', () => {
    const { units } = run([
      'Version 3.5 is installed here, e.g. in the main folder. It is the newest one.'
    ])
    expect(texts(units)).toEqual([
      'Version 3.5 is installed here, e.g. in the main folder.',
      'It is the newest one.'
    ])
  })

  it('releases a short first instruction as the next sentence starts', () => {
    const parser = new ReplyParser()
    expect(parser.push('Click Save now. ')).toEqual([])
    expect(texts(parser.push('Then'))).toEqual(['Click Save now.'])
  })

  it('joins a very short sentence with the next one', () => {
    const { units } = run(['Sure. Click the Save button in the toolbar.'])
    expect(texts(units)).toEqual(['Sure. Click the Save button in the toolbar.'])
  })

  it('flushes the last sentence that has no full stop', () => {
    const { units } = run(['Click the big orange button on the left'])
    expect(texts(units)).toEqual(['Click the big orange button on the left'])
  })

  it('splits at a new line', () => {
    expect(texts(run(['First line here\nSecond line here']).units)).toEqual([
      'First line here',
      'Second line here'
    ])
  })

  it('removes markdown marks', () => {
    expect(texts(run(['Press **Save** or `Ctrl+S` now.']).units)).toEqual([
      'Press Save or Ctrl+S now.'
    ])
  })

  it('leaves no space before a full stop where a tag was', () => {
    expect(
      texts(
        run(['Here is the Search box at the top [POINT:1,2] . Then more text goes on here.']).units
      )[0]
    ).toBe('Here is the Search box at the top.')
  })

  it('collects the spoken text for the history', () => {
    const { parser } = run(['Open the File menu at the top. [POINT:1,2] Then choose Save As.'])
    expect(parser.spoken).toBe('Open the File menu at the top. Then choose Save As.')
  })
})

describe('ReplyParser tags', () => {
  it('attaches a tag inside a sentence to that sentence', () => {
    const { units } = run([
      'Click the Save button [POINT:10,20:Save] to keep it. Done now, thanks.'
    ])
    expect(units[0]?.text).toBe('Click the Save button to keep it.')
    expect(units[0]?.tags).toHaveLength(1)
    expect(units[1]?.tags).toHaveLength(0)
  })

  it('attaches a tag after a full stop to the sentence before it', () => {
    const { units } = run([
      'Click the Save button in the corner. [POINT:10,20] Then close the window.'
    ])
    expect(units[0]?.tags).toHaveLength(1)
    expect(units[1]?.tags).toHaveLength(0)
  })

  it('attaches a tag at the start to the first sentence', () => {
    const { units } = run(['[POINT:10,20] Click the Save button in the corner.'])
    expect(units).toHaveLength(1)
    expect(units[0]?.tags).toHaveLength(1)
  })

  it('keeps several tags in order, across a split chunk', () => {
    const { units } = run([
      'First look at this [RING:1,2:One] and ',
      'this [BOX:1,2,30,40:Two]. Then at that thing [ARRO',
      'W:1,2,3,4:Three:screen2] over there.'
    ])
    const kinds = units.flatMap((u) => u.tags.map((t) => t.kind))
    expect(kinds).toEqual(['ring', 'box', 'arrow'])
    expect(units.map((u) => u.tags.length)).toEqual([2, 1])
  })

  it('never puts a tag in the spoken text', () => {
    const { units } = run(['Look here [POINT:1,2:Here:screen2] please, then wait [LINE:1,2,3,4].'])
    for (const u of units) expect(u.text).not.toMatch(/[[\]]|POINT|LINE/)
  })

  it('returns a tag-only unit at the end', () => {
    const { units } = run(['Look at the top bar here now. ', '[POINT:5,5]'])
    expect(units.flatMap((u) => u.tags)).toHaveLength(1)
  })

  it('collects up to three different suggestions and keeps them out of the speech', () => {
    const { units, parser } = run([
      'Use the search box at the top.',
      '[SUGGEST:How do I filter?][SUGGEST:How do I filter?][SUGGEST:What is a tag?]',
      '[SUGGEST:Can I undo it?][SUGGEST:One too many?]'
    ])
    expect(parser.suggestions).toEqual(['How do I filter?', 'What is a tag?', 'Can I undo it?'])
    expect(units.flatMap((u) => u.tags)).toHaveLength(0)
    expect(texts(units)).toEqual(['Use the search box at the top.'])
  })
})

describe('ReplyParser DO tag', () => {
  it('keeps only the first job and speaks the sentence', () => {
    const { units, parser } = run(['On it. [DO:a][DO:b]'])
    expect(parser.job).toBe('a')
    expect(texts(units)).toEqual(['On it.'])
  })

  it('has no job without a DO tag', () => {
    expect(run(['Click Save.']).parser.job).toBeNull()
  })
})
