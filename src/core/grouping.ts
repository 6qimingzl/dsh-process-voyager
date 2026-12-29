import type { IntentUnit, ToolIntentCategory } from './types.ts'

/** Defaults from v3.1; shown read-only in Settings. */
export const MAX_STEPS_PER_UNIT = 6
export const MAX_UNIT_DURATION_MS = 180_000
export const WAIT_LONG_MS = 60_000
export const STALL_WARN_MS = 90_000
export const STALL_CRITICAL_MS = 180_000
export const REPEATED_ERROR_THRESHOLD = 2
export const REPEATED_EDIT_THRESHOLD = 3
export const DETOUR_STREAK_THRESHOLD = 2
export const CATCHUP_AWAY_MS = 5 * 60_000

export type PhaseFamily = 'explore' | 'modify' | 'verify' | 'other'

export function phaseFamily(category: ToolIntentCategory | undefined): PhaseFamily {
  switch (category) {
    case 'read':
    case 'search':
    case 'web':
      return 'explore'
    case 'edit':
      return 'modify'
    case 'test':
    case 'build':
      return 'verify'
    default:
      return 'other'
  }
}

export function isExplicitPhase(family: PhaseFamily | undefined): family is 'explore' | 'modify' | 'verify' {
  return family === 'explore' || family === 'modify' || family === 'verify'
}

/** Only a switch between two explicit work phases cuts a unit. */
export function shouldSplitOnPhase(current: PhaseFamily | undefined, next: PhaseFamily): boolean {
  return isExplicitPhase(current) && isExplicitPhase(next) && current !== next
}

export type StepSplitReason = 'max_steps' | 'max_duration'

/** Called just before a new step joins the active unit. */
export function splitReasonBeforeStep(unit: Pick<IntentUnit, 'startedAt' | 'stepIds'>, at: number): StepSplitReason | null {
  if (new Set(unit.stepIds).size >= MAX_STEPS_PER_UNIT) return 'max_steps'
  if (at - unit.startedAt > MAX_UNIT_DURATION_MS) return 'max_duration'
  return null
}

/** Used when a long-running unit gets its next tool call inside the same step. */
export function shouldSplitOnDuration(unit: Pick<IntentUnit, 'startedAt' | 'toolCallIds'>, at: number): boolean {
  return unit.toolCallIds.length > 0 && at - unit.startedAt > MAX_UNIT_DURATION_MS
}
