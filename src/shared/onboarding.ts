/** The steps of the first-run tour, in order. The page has one section for each (onboarding.html). */
export const TOUR_STEPS = [
  'step-key',
  'step-mic',
  'step-screen',
  'step-keys',
  'step-morning',
  'step-demo'
] as const

export const SCREEN_STEP = TOUR_STEPS.indexOf('step-screen')
export const SHORTCUT_STEP = TOUR_STEPS.indexOf('step-keys')

/**
 * macOS uses a new Screen Recording permission only after the app starts again. The tour asks for
 * that restart one time, at the end, when the permission was not on at the start (ADR 0012).
 */
export const restartNeeded = (platform: string, screenAtStart: string): boolean =>
  platform === 'darwin' && screenAtStart !== 'granted'

/**
 * The step that the tour opens at. After a quit in the tour, it opens at the saved step. When the
 * user turned on Screen Recording and macOS started the app again, it goes on after Screen.
 */
export function startStep(saved: number, done: boolean, screenNow: string): number {
  if (done) return 0
  return saved === SCREEN_STEP && screenNow === 'granted' ? SHORTCUT_STEP : saved
}
