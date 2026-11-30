import type { OverlayApi, SettingsApi } from '../shared/ipc'

declare global {
  interface Window {
    openrobin: OverlayApi
    openrobinSettings: SettingsApi
  }
}
