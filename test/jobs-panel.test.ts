import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'

// The Marker look of the jobs window and the panel (issue 31). No DOM here: read the markup as text.
const handlers = new Map<string, (...a: unknown[]) => unknown>()
const sender = {}
vi.mock('electron', () => ({
  ipcMain: {
    handle: (ch: string, fn: (...a: unknown[]) => unknown) => handlers.set(ch, fn),
    on: (ch: string, fn: (...a: unknown[]) => unknown) => handlers.set(ch, fn)
  },
  BrowserWindow: class {
    webContents = Object.assign(sender, {
      setWindowOpenHandler: () => undefined,
      on: () => undefined,
      send: () => undefined
    })
    removeMenu(): void {}
    once(): void {}
    on(): void {}
    loadFile(): Promise<void> {
      return Promise.resolve()
    }
    isDestroyed(): boolean {
      return false
    }
  }
}))

const { IPC } = await import('../src/shared/ipc')
const { setLocale } = await import('../src/shared/i18n')
const { questionParts, stepMark } = await import('../src/shared/job-labels')
const { registerJobsIpc, openJobsWindow } = await import('../src/main/agent/jobs-window')

const read = (f: string): string => readFileSync(`src/renderer/${f}`, 'utf8')
/** The declarations of the first rule whose selector list holds `sel`. */
const rule = (css: string, sel: string): string => {
  for (const m of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    if (m[1]!.split(',').some((s) => s.trim() === sel)) return m[2]!
  }
  return ''
}

afterEach(() => setLocale('en'))

describe('jobs window steps', () => {
  it('a done step shows the check mark, any other outcome does not', () => {
    expect(stepMark('ok')).toBe('check')
    for (const o of ['denied', 'blocked', 'stopped', 'error'] as const) {
      expect(stepMark(o)).not.toBe('check')
    }
  })

  it('the check mark is a pen-blue stroke of 3px with round caps', () => {
    const mark = rule(read('jobs.css'), '.mark')
    expect(mark).toMatch(/stroke:\s*var\(--pen\)/)
    expect(mark).toMatch(/stroke-width:\s*3/)
    expect(mark).toMatch(/stroke-linecap:\s*round/)
    expect(read('jobs.ts')).toMatch(/aria-hidden', 'true'/)
  })

  it('the waiting step has an open pen-blue ring and bold text', () => {
    const html = read('jobs.html')
    const wait = /<div id="live-wait"[\s\S]*?<\/div>\s*<\/div>\s*<\/div>/.exec(html)?.[0] ?? ''
    expect(wait).toMatch(/class="ring"/)
    expect(wait).toMatch(/<b data-i18n="agent.waitingPermission">/)
    const ring = rule(read('jobs.css'), '.ring')
    expect(ring).toMatch(/border:\s*3px solid var\(--pen\)/)
    expect(ring).toMatch(/border-radius:\s*50%/)
  })
})

describe('jobs window permission card', () => {
  const html = read('jobs.html')

  it('shows Allow once (primary), Allow for this job and Deny', () => {
    const card = /<div class="perm"[\s\S]*?<\/div>\s*<\/div>/.exec(html)?.[0] ?? ''
    const buttons = [...card.matchAll(/<button id="([\w-]+)"[^>]*data-i18n="([\w.]+)"/g)].map(
      (m) => `${m[1]} ${m[2]}`
    )
    expect(buttons).toEqual([
      'perm-once panel.allowOnce',
      'perm-job panel.allowJob',
      'perm-deny panel.deny'
    ])
    expect(card).toMatch(/id="perm-once"[^>]*class="primary"/)
  })

  it('sits under the waiting step, indented 32px, in a 2px pen-blue border', () => {
    const perm = rule(read('jobs.css'), '.perm')
    expect(perm).toMatch(/margin-left:\s*32px/)
    expect(perm).toMatch(/border:\s*2px solid var\(--pen\)/)
    expect(perm).toMatch(/padding:\s*18px 20px/)
  })

  it('sends a type or key answer to the panel, which never takes the focus', () => {
    const wait = /<div id="live-wait"[\s\S]*?<\/section>/.exec(html)?.[0] ?? ''
    expect(wait).toMatch(/id="perm-panel"[^>]*data-i18n="jobs.answerInPanel"/)
    expect(read('jobs.ts')).toMatch(/perm-buttons'\)\.hidden = s\.approve\.keys/)
    expect(readFileSync('src/main/agent/index.ts', 'utf8')).toMatch(/if \(asking\?\.keys\) return/)
  })

  it('lets the buttons wrap, so a long Filipino label is never cut', () => {
    expect(rule(read('jobs.css'), '.perm-buttons')).toMatch(/flex-wrap:\s*wrap/)
  })

  it('marks only the action words of the question', () => {
    expect(questionParts()).toEqual(['OpenRobin wants to do this: ', ''])
    setLocale('fil')
    const [before, after] = questionParts()
    expect(before + after).not.toContain('{action}')
    expect(before).not.toBe('')
  })
})

describe('jobs window answer', () => {
  it('passes Allow once, Allow for this job and Deny from the jobs window only', () => {
    const answer = vi.fn()
    registerJobsIpc({
      snapshot: () => ({}) as never,
      start: async () => null,
      stop: () => undefined,
      clearHistory: () => undefined,
      answer
    })
    const on = handlers.get(IPC.jobsAnswer)!
    on({ sender }, 'once')
    expect(answer).not.toHaveBeenCalled()
    openJobsWindow()
    on({ sender: {} }, 'once')
    on({ sender }, 'stop')
    on({ sender }, 'anything')
    expect(answer).not.toHaveBeenCalled()
    for (const a of ['once', 'job', 'deny']) on({ sender }, a)
    expect(answer.mock.calls).toEqual([['once'], ['job'], ['deny']])
  })
})

describe('jobs window history', () => {
  it('gives each status its colour', () => {
    const css = read('jobs.css')
    expect(rule(css, '.st-done')).toMatch(/color:\s*var\(--ok\)/)
    expect(rule(css, '.st-stopped')).toMatch(/color:\s*var\(--ink\)/)
    expect(rule(css, '.st-limit')).toMatch(/color:\s*var\(--warn\)/)
    expect(rule(css, '.st-failed')).toMatch(/color:\s*var\(--danger\)/)
    expect(read('tokens.css').toLowerCase()).toContain('--warn: #8a4b00')
    expect(read('jobs.ts')).toMatch(/`st-\$\{j\.status\}`/)
  })

  it('keeps the empty text for a cleared history', () => {
    expect(read('jobs.html')).toMatch(/id="empty"[^>]*data-i18n="jobs.noJobsYet"/)
  })

  it('lets a long task wrap and keeps the Stop button in the window', () => {
    const css = read('jobs.css')
    expect(rule(css, '.run-text')).toMatch(/min-width:\s*0/)
    expect(rule(css, '.task')).toMatch(/overflow-wrap:\s*anywhere/)
  })
})

describe('panel', () => {
  const css = read('panel.css')
  const html = read('panel.html')

  it('the control state shows the pen-blue top bar', () => {
    expect(rule(css, '.agent')).toMatch(/border-top:\s*6px solid var\(--pen\)/)
  })

  it('the cards are white with the Marker shadow', () => {
    const card = rule(css, '.card')
    expect(card).toMatch(/background:\s*var\(--paper\)/)
    expect(card).toMatch(/box-shadow:\s*var\(--shadow\)/)
    expect(read('tokens.css')).toMatch(/--shadow:\s*0 12px 30px rgb\(23 32 43 \/ 18%\)/)
  })

  it('stacks the three answers at full width, Allow once first, and Always allow last (ADR 0030)', () => {
    const block = /<div id="agent-approve"[\s\S]*?<\/div>\s*<\/div>/.exec(html)?.[0] ?? ''
    expect([...block.matchAll(/<button id="([\w-]+)"/g)].map((m) => m[1])).toEqual([
      'agent-once',
      'agent-job',
      'agent-deny',
      'agent-always'
    ])
    expect(rule(css, '.stack')).toMatch(/flex-direction:\s*column/)
  })

  it('the follow-up questions are 36px outline pills', () => {
    const pill = rule(css, '.pill')
    expect(pill).toMatch(/height:\s*36px/)
    expect(pill).toMatch(/border:\s*1px solid var\(--field-border\)/)
    expect(pill).toMatch(/border-radius:\s*999px/)
    expect(pill).toMatch(/font-size:\s*14px/)
    expect(rule(css, '.pills')).toMatch(/gap:\s*8px/)
  })

  it('the ask box keeps Ask as its first button and shows the Enter and Esc hint', () => {
    const form = /<form id="ask"[\s\S]*?<\/form>/.exec(html)?.[0] ?? ''
    expect(/<button[^>]*>/.exec(form)?.[0]).toMatch(/type="submit"/)
    expect(form).toMatch(/data-i18n="panel.enterAsks"/)
    expect(form).toMatch(/data-i18n="panel.escCloses"/)
  })
})
