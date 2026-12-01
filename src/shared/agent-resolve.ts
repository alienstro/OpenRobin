/**
 * Maps the pixels of the model to the desktop. The model answers in pixels of the image of one
 * screen. The agent needs global logical pixels (where the pointer goes), and the overlay needs
 * pixels of one display (where the drawing goes). It uses the same map as the reply tags.
 */
import type { AgentAction, ResolvedAction } from './agent-action'
import type { ScreenInfo } from './annotations'
import { mapToOverlay, type Point } from './pointing'

/**
 * `origins` holds the top-left corner of each display in global logical pixels. Returns null when
 * the screen of the action is unknown: a wrong screen means a wrong place.
 */
export function resolveAction(
  a: AgentAction,
  screens: ScreenInfo[],
  origins: ReadonlyMap<number, Point>
): ResolvedAction | null {
  if (a.kind === 'type' || a.kind === 'key' || a.kind === 'tool') return a
  const screen = screens.find((s) => s.index === a.screen)
  const origin = screen && origins.get(screen.displayId)
  if (!screen || !origin) return null
  const local = mapToOverlay({ x: a.x, y: a.y }, screen.sent, screen.display)
  return {
    ...a,
    displayId: screen.displayId,
    local,
    at: { x: origin.x + local.x, y: origin.y + local.y }
  }
}
