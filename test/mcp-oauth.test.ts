import { describe, expect, it } from 'vitest'
import { LoopbackCatcher } from '../src/main/mcp/loopback'

describe('OAuth loopback catcher', () => {
  it('accepts the code that comes with the right state', async () => {
    const c = new LoopbackCatcher()
    const url = await c.listen()
    const res = await fetch(`${url}?code=abc&state=${c.state}`)
    expect(res.status).toBe(200)
    expect(await c.code).toBe('abc')
    c.close()
  })

  it('refuses a code with a wrong state or a wrong path', async () => {
    const c = new LoopbackCatcher()
    const url = await c.listen()
    expect((await fetch(`${url}?code=abc&state=wrong`)).status).toBe(400)
    expect(
      (await fetch(url.replace('/callback', '/other') + `?code=abc&state=${c.state}`)).status
    ).toBe(400)
    expect(await Promise.race([c.code, new Promise((r) => setTimeout(() => r('none'), 100))])).toBe(
      'none'
    )
    c.close()
  })
})
