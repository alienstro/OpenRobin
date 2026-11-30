import { mkdtemp, readFile, rm, stat, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { MemoryStore } from '../src/main/memory-store'

let dir: string
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'openrobin-mem-'))
})
afterEach(() => rm(dir, { recursive: true, force: true }))

describe('MemoryStore', () => {
  it('starts empty and recalls nothing', async () => {
    const m = new MemoryStore(dir)
    expect(await m.recall('anything')).toBeNull()
    expect((await m.snapshot()).history).toEqual([])
  })

  it('keeps a preference in PROFILE.md and reads it in a new instance', async () => {
    const m = new MemoryStore(dir)
    expect(await m.remember(['answer length: short'])).toBe(true)
    expect(await m.remember(['answer length: short'])).toBe(false)
    expect(await readFile(join(dir, 'PROFILE.md'), 'utf8')).toContain('- answer length: short')
    const again = new MemoryStore(dir)
    expect(await again.recall('hello')).toContain('answer length: short')
  })

  it('writes the files for the user only, with no leftover temp file', async () => {
    const m = new MemoryStore(dir)
    await m.remember(['language: Spanish'])
    await m.addSummary('The user learned to export a PDF.')
    expect((await stat(join(dir, 'PROFILE.md'))).mode & 0o777).toBe(0o600)
    expect((await readdir(dir)).sort()).toEqual(['PROFILE.md', 'history.json'])
  })

  it('saves summaries and recalls the ones that fit the question', async () => {
    const m = new MemoryStore(dir)
    await m.addSummary('The user exported a spreadsheet to PDF.')
    await m.addSummary('The user asked about the weather widget.')
    const block = (await m.recall('export the spreadsheet again')) ?? ''
    expect(block).toContain('exported a spreadsheet')
    const again = new MemoryStore(dir)
    expect((await again.snapshot()).history).toHaveLength(2)
  })

  it('lets the user edit the profile and drops junk lines', async () => {
    const m = new MemoryStore(dir)
    const saved = await m.setProfileText('# my notes\n- name: Sam\nrandom line\n- [x] bad')
    expect(saved).toContain('- name: Sam')
    expect(saved).not.toContain('random line')
    expect((await m.snapshot()).profile).toBe(saved)
  })

  it('deletes one entry', async () => {
    const m = new MemoryStore(dir)
    await m.addSummary('one')
    await m.addSummary('two')
    const [first] = (await m.snapshot()).history
    await m.deleteEntry(first?.id ?? '')
    expect((await m.snapshot()).history.map((e) => e.summary)).toEqual(['two'])
  })

  it('clears everything, also on disk', async () => {
    const m = new MemoryStore(dir)
    await m.remember(['a: b'])
    await m.addSummary('s')
    await m.clear()
    expect(await readdir(dir)).toEqual([])
    expect(await new MemoryStore(dir).recall('x')).toBeNull()
  })

  it('treats broken files as an empty memory', async () => {
    const { writeFile } = await import('node:fs/promises')
    await writeFile(join(dir, 'history.json'), '{not json')
    const m = new MemoryStore(dir)
    expect((await m.snapshot()).history).toEqual([])
  })
})
