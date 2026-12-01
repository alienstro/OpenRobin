/**
 * The browser backend of a job: it turns the actions of the agent into commands for the extension.
 * It keeps the last snapshot, so the approval prompt shows the label that the extension reported
 * and the extension can check that the page is still the same. A change of the page makes the
 * refs old: the next action needs a new read.
 */
import {
  normalizeSnapshot,
  parseWebUrl,
  type PageElement,
  type PageSnapshot
} from '../../shared/browser'
import { oneLine } from '../../shared/mcp'
import type { BrowserBackend } from '../agent/job'
import type { BrowserServer } from './server'

/** A text about the page after an action. The title and the address come from the page. */
function pageNote(verb: string, data: unknown): string {
  const o = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>
  const url = parseWebUrl(o['url'])
  return `${verb}. The page is now "${oneLine(o['title'], 120)}"${url ? ` (${url})` : ''}. Read the page again.`
}

export class BrowserLink implements BrowserBackend {
  private snapshot: PageSnapshot | null = null

  constructor(private readonly server: BrowserServer) {}

  connected(): boolean {
    return this.server.connectedCount() > 0
  }

  async read(signal: AbortSignal): Promise<PageSnapshot> {
    const snap = normalizeSnapshot(await this.server.request({ cmd: 'read' }, signal))
    if (!snap) throw new Error('The page cannot be read. Only http and https pages can.')
    this.snapshot = snap
    return snap
  }

  element(ref: number): { element: PageElement; url: string } | null {
    const element = this.snapshot?.elements.find((e) => e.ref === ref)
    return element && this.snapshot ? { element, url: this.snapshot.url } : null
  }

  async click(ref: number, signal: AbortSignal): Promise<string> {
    const { element, url } = this.need(ref)
    const data = await this.server.request(
      { cmd: 'click', ref, expect: { url, label: element.label } },
      signal
    )
    this.snapshot = null
    return pageNote('Clicked', data)
  }

  async type(ref: number, text: string, signal: AbortSignal): Promise<string> {
    const { element, url } = this.need(ref)
    if (element.sensitive) throw new Error('The agent never types into a secret field.')
    const data = await this.server.request(
      { cmd: 'type', ref, text, expect: { url, label: element.label } },
      signal
    )
    this.snapshot = null
    return pageNote('Typed', data)
  }

  async go(url: string, signal: AbortSignal): Promise<string> {
    // The tab must still show the page of the last read, if there was one (review N4).
    const data = await this.server.request(
      { cmd: 'go', url, ...(this.snapshot ? { expectUrl: this.snapshot.url } : {}) },
      signal
    )
    this.snapshot = null
    return pageNote('Opened', data)
  }

  private need(ref: number): { element: PageElement; url: string } {
    const found = this.element(ref)
    if (!found) throw new Error('That element is not in the last page read.')
    return found
  }
}
