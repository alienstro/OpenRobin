import { Menu, Tray, app, nativeImage } from 'electron'
import { join } from 'node:path'
import { getApiKey } from './keystore'
import { newConversation, openTyped, stopAll } from './loop'
import { openOnboarding } from './onboarding'
import { openSettings } from './settings-window'
import { openJobsWindow } from './agent'
import { updateMenuItems } from './updater'

let tray: Tray | null = null
let activity = 'Ready'

function buildMenu(): Menu {
  const busy = activity !== 'Ready'
  return Menu.buildFromTemplate([
    {
      label: getApiKey() ? `OpenRobin: ${activity}` : 'OpenRobin: needs an API key',
      enabled: false
    },
    { label: 'Type a question…', click: () => openTyped() },
    { label: 'Agent jobs…', click: () => openJobsWindow() },
    { label: 'Stop', enabled: busy, click: () => stopAll() },
    { label: 'New conversation', click: () => newConversation() },
    { type: 'separator' },
    { label: 'Settings…', click: () => openSettings() },
    { label: 'Welcome tour…', click: () => openOnboarding() },
    ...updateMenuItems(),
    { type: 'separator' },
    { label: 'Quit OpenRobin', click: () => app.quit() }
  ])
}

/** Build the menu again, for example when an update is ready. */
export function refreshTrayMenu(): void {
  tray?.setContextMenu(buildMenu())
}

export function setTrayStatus(label: string): void {
  activity = label
  tray?.setContextMenu(buildMenu())
}

export function createTray(): void {
  // macOS reads the "Template" file name: a black shape that the menu bar tints. It loads
  // trayTemplate@2x.png for Retina by itself.
  const file = process.platform === 'darwin' ? 'trayTemplate.png' : 'tray.png'
  const icon = nativeImage.createFromPath(join(import.meta.dirname, '../../resources', file))
  tray = new Tray(icon.isEmpty() ? nativeImage.createEmpty() : icon)
  tray.setToolTip('OpenRobin')
  tray.setContextMenu(buildMenu())
  tray.on('click', () => openSettings())
}
