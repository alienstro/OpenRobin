/**
 * Runs the fixed system commands of direct commands (ADR 0021). No shell runs them, and no text
 * of the user goes into a command: the search query goes only into an encoded web address.
 */
import { spawn } from 'node:child_process'
import { accessSync, constants } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'
import { shell } from 'electron'
import { appCommand, searchUrl, type AppId } from '../../shared/agent-direct'
import { appName } from '../../shared/agent-action'
import { t } from '../../shared/i18n'
import type { DesktopBackend } from './job'

const onPath = (program: string): boolean =>
  (process.env['PATH'] ?? '').split(delimiter).some((dir) => {
    if (!dir) return false
    try {
      accessSync(join(dir, program), constants.X_OK)
      return true
    } catch {
      return false
    }
  })

/** Resolves when the program started (Linux) or when `open` ended with 0 (macOS). */
function launch(file: string, args: string[], waitForExit: boolean): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { detached: !waitForExit, stdio: 'ignore' })
    child.once('error', reject)
    if (waitForExit) {
      child.once('exit', (code) => (code === 0 ? resolve() : reject(new Error(`exit ${code}`))))
    } else {
      child.once('spawn', () => {
        child.unref()
        resolve()
      })
    }
  })
}

export const desktop: DesktopBackend = {
  async openApp(app: AppId) {
    const cmd = appCommand(app, process.platform, onPath, homedir())
    const fail = (): Error => new Error(t('job.appMissing', { app: appName(app) }))
    if (!cmd) throw fail()
    // `open` ends at once and tells if the app is there. A Linux app runs on, so wait for its start.
    await launch(cmd.file, cmd.args, process.platform === 'darwin').catch(() => {
      throw fail()
    })
  },
  openSite: (url) => shell.openExternal(url),
  async search(query: string) {
    await shell.openExternal(searchUrl(query))
  }
}
