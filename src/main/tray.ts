import { Menu, Tray, app, nativeImage } from 'electron'
import { join } from 'node:path'
import { getApiKey } from './keystore'
import { newConversation, openTyped, stopAll } from './loop'
import { openOnboarding } from './onboarding'
import { openSettings } from './settings-window'
import { openJobsWindow } from './agent'
import { t } from '../shared/i18n'
import { updateMenuItems } from './updater'

let tray: Tray | null = null
/** The marker of an idle app. The tray shows the translated text. */
const READY = 'Ready'
let activity = READY

function buildMenu(): Menu {
  const busy = activity !== READY
  return Menu.buildFromTemplate([
    {
      label: getApiKey()
        ? t('tray.status', { activity: busy ? activity : t('tray.status.ready') })
        : t('tray.needsKey'),
      enabled: false
    },
    { label: t('tray.type'), click: () => openTyped() },
    { label: t('tray.jobs'), click: () => openJobsWindow() },
    { label: t('tray.stop'), enabled: busy, click: () => stopAll() },
    { label: t('tray.newConversation'), click: () => newConversation() },
    { type: 'separator' },
    { label: t('tray.settings'), click: () => openSettings() },
    { label: t('tray.tour'), click: () => openOnboarding() },
    ...updateMenuItems(),
    { type: 'separator' },
    { label: t('tray.quit'), click: () => app.quit() }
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
  tray.setToolTip(t('tray.tooltip'))
  tray.setContextMenu(buildMenu())
  tray.on('click', () => openSettings())
}
