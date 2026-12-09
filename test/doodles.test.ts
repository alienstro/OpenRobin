import { describe, expect, it } from 'vitest'
import { DOODLE_NAMES, DOODLES, isDoodleName } from '../src/shared/doodles'

describe('doodle set', () => {
  it('has a doodle for each name', () => {
    expect(DOODLE_NAMES).toHaveLength(12)
    for (const name of DOODLE_NAMES) expect(DOODLES[name], name).toBeDefined()
  })

  it('keeps each point inside 0..100', () => {
    for (const name of DOODLE_NAMES) {
      for (const [x, y] of DOODLES[name].flat()) {
        expect(x, name).toBeGreaterThanOrEqual(0)
        expect(x, name).toBeLessThanOrEqual(100)
        expect(y, name).toBeGreaterThanOrEqual(0)
        expect(y, name).toBeLessThanOrEqual(100)
      }
    }
  })

  it('keeps each doodle inside the sketch limits', () => {
    for (const name of DOODLE_NAMES) {
      const strokes = DOODLES[name]
      expect(strokes.length, name).toBeGreaterThanOrEqual(1)
      expect(strokes.length, name).toBeLessThanOrEqual(8)
      for (const s of strokes) {
        expect(s.length, name).toBeGreaterThanOrEqual(2)
        expect(s.length, name).toBeLessThanOrEqual(48)
      }
    }
  })

  it('knows the doodle names', () => {
    expect(isDoodleName('apple')).toBe(true)
    expect(isDoodleName('dragon')).toBe(false)
  })
})
