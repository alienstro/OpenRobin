import type { JobsApi, OnboardingApi, OverlayApi, PanelApi, SettingsApi } from '../shared/ipc'

declare global {
  interface Window {
    openrobin: OverlayApi
    openrobinSettings: SettingsApi
    openrobinPanel: PanelApi
    openrobinOnboarding: OnboardingApi
    openrobinJobs: JobsApi
  }
}
