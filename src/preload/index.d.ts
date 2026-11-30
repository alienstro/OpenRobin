import type { OverlayApi, PanelApi, SettingsApi } from '../shared/ipc'

declare global {
  interface Window {
    openrobin: OverlayApi
    openrobinSettings: SettingsApi
    openrobinPanel: PanelApi
  }
}
