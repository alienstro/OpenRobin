/**
 * The files of the long-term memory: `PROFILE.md` (preferences, editable by the user) and
 * `history.json` (short summaries of past conversations). Text only, never a screenshot.
 * The class takes the folder as a parameter and has no Electron imports, so tests can use a
 * temporary folder.
 */
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import {
  addSummary,
  applyPreference,
  buildMemoryBlock,
  normalizeHistory,
  parseProfile,
  selectRelevant,
  serializeProfile,
  type HistoryEntry
} from '../shared/memory'

/** The bullet lines of the profile, for an editor. The file adds its own header. */
const editorText = (lines: string[]): string => lines.map((l) => `- ${l}`).join('\n')

export interface MemorySnapshot {
  /** The preferences as "- name: value" lines, ready for an editor. */
  profile: string
  history: HistoryEntry[]
}

export class MemoryStore {
  private profile: string[] = []
  private history: HistoryEntry[] = []
  private loaded = false

  constructor(private readonly dir: string) {}

  private get profileFile(): string {
    return join(this.dir, 'PROFILE.md')
  }
  private get historyFile(): string {
    return join(this.dir, 'history.json')
  }

  /** Read the files. A missing or broken file is an empty memory. */
  async load(): Promise<void> {
    this.profile = await readFile(this.profileFile, 'utf8').then(parseProfile, () => [])
    this.history = await readFile(this.historyFile, 'utf8').then(
      (t) => {
        try {
          return normalizeHistory(JSON.parse(t))
        } catch {
          return []
        }
      },
      () => []
    )
    this.loaded = true
  }

  private async write(file: string, text: string): Promise<void> {
    await mkdir(this.dir, { recursive: true, mode: 0o700 })
    const tmp = `${file}.${randomUUID()}.tmp`
    await writeFile(tmp, text, { mode: 0o600 })
    await rename(tmp, file)
  }

  private async saveProfile(): Promise<void> {
    await this.write(this.profileFile, serializeProfile(this.profile))
  }
  private async saveHistory(): Promise<void> {
    await this.write(this.historyFile, JSON.stringify(this.history, null, 2))
  }

  async snapshot(): Promise<MemorySnapshot> {
    if (!this.loaded) await this.load()
    return { profile: editorText(this.profile), history: [...this.history] }
  }

  /** The memory block for the system prompt, for this question. Null when there is nothing. */
  async recall(query: string): Promise<string | null> {
    if (!this.loaded) await this.load()
    return buildMemoryBlock(this.profile, selectRelevant(this.history, query))
  }

  /** Apply the REMEMBER tags of one reply. Returns true when the profile changed. */
  async remember(raw: string[]): Promise<boolean> {
    if (!this.loaded) await this.load()
    const before = this.profile.join('\n')
    for (const r of raw) this.profile = applyPreference(this.profile, r)
    if (this.profile.join('\n') === before) return false
    await this.saveProfile()
    return true
  }

  /** The user edited PROFILE.md in the settings window. */
  async setProfileText(markdown: string): Promise<string> {
    this.profile = parseProfile(markdown)
    this.loaded = true
    await this.saveProfile()
    return editorText(this.profile)
  }

  async addSummary(summary: string, now = new Date()): Promise<void> {
    if (!this.loaded) await this.load()
    const next = addSummary(this.history, summary, now, randomUUID())
    if (next === this.history) return
    this.history = next
    await this.saveHistory()
  }

  async deleteEntry(id: string): Promise<void> {
    if (!this.loaded) await this.load()
    this.history = this.history.filter((e) => e.id !== id)
    await this.saveHistory()
  }

  /** Forget everything and remove the files. */
  async clear(): Promise<void> {
    this.profile = []
    this.history = []
    this.loaded = true
    await Promise.all([
      rm(this.profileFile, { force: true }),
      rm(this.historyFile, { force: true })
    ])
  }
}
