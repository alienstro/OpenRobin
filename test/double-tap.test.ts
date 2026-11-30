import { describe, expect, it } from 'vitest'
import { DoubleTapDetector, type KeyEvent } from '../src/shared/double-tap'

const down = (t: number, key: KeyEvent['key'] = 'ctrl'): KeyEvent => ({ type: 'down', key, t })
const up = (t: number, key: KeyEvent['key'] = 'ctrl'): KeyEvent => ({ type: 'up', key, t })
const feed = (d: DoubleTapDetector, evs: KeyEvent[]): boolean[] => evs.map((e) => d.handle(e))

describe('DoubleTapDetector', () => {
  it('fires on the release of the second quick tap', () => {
    const d = new DoubleTapDetector('ctrl')
    expect(feed(d, [down(0), up(80), down(200), up(260)])).toEqual([false, false, false, true])
  })

  it('does not fire for one tap', () => {
    expect(feed(new DoubleTapDetector('ctrl'), [down(0), up(80)])).toEqual([false, false])
  })

  it('does not fire when the taps are too far apart', () => {
    const d = new DoubleTapDetector('ctrl')
    expect(feed(d, [down(0), up(80), down(900), up(960)]).includes(true)).toBe(false)
  })

  it('does not fire for a long press', () => {
    const d = new DoubleTapDetector('ctrl')
    expect(feed(d, [down(0), up(600), down(700), up(760)]).includes(true)).toBe(false)
  })

  it('ignores a shortcut such as Ctrl+C between the taps', () => {
    const d = new DoubleTapDetector('ctrl')
    const evs = [down(0), up(60), down(120), down(150, 'other'), up(170, 'other'), up(200)]
    expect(feed(d, evs).includes(true)).toBe(false)
  })

  it('ignores a key between the two taps', () => {
    const d = new DoubleTapDetector('ctrl')
    const evs = [down(0), up(60), down(100, 'other'), up(120, 'other'), down(150), up(200)]
    expect(feed(d, evs).includes(true)).toBe(false)
  })

  it('ignores key repeat of a held modifier', () => {
    const d = new DoubleTapDetector('ctrl')
    expect(feed(d, [down(0), down(30), down(60), up(90)]).includes(true)).toBe(false)
  })

  it('needs a new pair after it fires', () => {
    const d = new DoubleTapDetector('ctrl')
    const evs = [down(0), up(50), down(100), up(150), down(200), up(250)]
    expect(feed(d, evs)).toEqual([false, false, false, true, false, false])
  })

  it('watches only its own modifier', () => {
    const d = new DoubleTapDetector('alt')
    expect(feed(d, [down(0), up(50), down(100), up(150)]).includes(true)).toBe(false)
    expect(
      feed(d, [down(1000, 'alt'), up(1050, 'alt'), down(1100, 'alt'), up(1150, 'alt')])
    ).toEqual([false, false, false, true])
  })
})
