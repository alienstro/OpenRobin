import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import type { KeyCombo, MouseButton, ScrollDir } from '../../shared/agent-action'
import type { Point } from '../../shared/pointing'
import type { InputBackend } from './input'

export const CUA_PATH = '/Applications/CuaDriver.app/Contents/MacOS/cua-driver'
type Args = Record<string, unknown>
function fields(value: unknown): Args {
  return value && typeof value === 'object' ? (value as Args) : {}
}
interface Driver {
  open(signal: AbortSignal): Promise<boolean>
  send(name: string, args: Args, signal: AbortSignal): Promise<void>
  close(): Promise<void>
}

export class CuaDriver implements Driver {
  private readonly client = new Client(
    { name: 'openrobin', version: '0.1.1' },
    { capabilities: {} }
  )
  async open(signal: AbortSignal): Promise<boolean> {
    const transport = new StdioClientTransport({
      command: CUA_PATH,
      args: ['mcp'],
      stderr: 'ignore'
    })
    const options = { signal, timeout: 5000 }
    await this.client.connect(transport, options)
    const result = await this.client.callTool(
      { name: 'check_permissions', arguments: {} },
      undefined,
      options
    )
    return !result.isError && fields(result.structuredContent)['accessibility'] === true
  }
  async send(name: string, args: Args, signal: AbortSignal): Promise<void> {
    const result = await this.client.callTool({ name, arguments: args }, undefined, {
      signal,
      timeout: 10000
    })
    if (result.isError || fields(result.structuredContent)['effect'] === 'failed')
      throw new Error(`Cua Driver: ${name} failed`)
  }
  close(): Promise<void> {
    return this.client.close()
  }
}

// ADR 0023. Select one backend before the first action. Never replay an uncertain result.
export class CuaInput implements InputBackend {
  private readonly ctl = new AbortController()
  private useNative = false
  private point: Point | null = null
  constructor(
    private readonly native: InputBackend,
    private readonly driver: Driver,
    private readonly scale: number
  ) {}
  get name(): string {
    return this.useNative ? this.native.name : 'Cua Driver'
  }
  async start(): Promise<void> {
    const ready = await this.driver.open(this.ctl.signal).catch(() => false)
    this.ctl.signal.throwIfAborted()
    if (ready) return
    await this.driver.close().catch(() => undefined)
    this.ctl.signal.throwIfAborted()
    this.useNative = true
    await this.native.start()
  }
  private async send(name: string, args: Args, signal = this.ctl.signal): Promise<void> {
    signal.throwIfAborted()
    await this.driver.send(name, { scope: 'desktop', ...args }, signal)
  }
  private target(): Point {
    if (!this.point) throw new Error('The action has no position.')
    return this.point
  }
  async moveTo(p: Point): Promise<void> {
    if (this.useNative) return this.native.moveTo(p)
    this.point = null
    const target = { x: Math.round(p.x * this.scale), y: Math.round(p.y * this.scale) }
    await this.send('move_cursor', target)
    this.point = target
  }
  async click(button: MouseButton, count: 1 | 2): Promise<void> {
    if (this.useNative) return this.native.click(button, count)
    await this.send('click', { ...this.target(), button, count })
  }
  async scroll(dir: ScrollDir, amount: number): Promise<void> {
    if (this.useNative) return this.native.scroll(dir, amount)
    await this.send('scroll', { ...this.target(), direction: dir, by: 'line', amount })
  }
  async typeText(text: string, signal: AbortSignal): Promise<void> {
    if (this.useNative) return this.native.typeText(text, signal)
    await this.send('type_text', { text, delay_ms: 0 }, AbortSignal.any([signal, this.ctl.signal]))
  }
  async pressKey(combo: KeyCombo): Promise<void> {
    if (this.useNative) return this.native.pressKey(combo)
    const modifiers: string[] = combo.modifiers.map((m) =>
      m === 'meta' ? 'cmd' : m === 'alt' ? 'option' : m
    )
    if (combo.key === 'Delete') modifiers.push('fn')
    const key =
      combo.key === 'Enter'
        ? 'return'
        : combo.key === 'Backspace'
          ? 'delete'
          : combo.key.toLowerCase()
    await this.send('press_key', { key, modifiers })
  }
  async releaseAll(): Promise<void> {
    if (this.useNative) await this.native.releaseAll()
  }
  cancel(): void {
    this.ctl.abort()
  }
  async close(): Promise<void> {
    this.cancel()
    if (this.useNative) return this.native.close()
    await this.driver.close()
  }
}
