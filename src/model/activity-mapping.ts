/** Session activity mapping, generation-local observation tracking, and Running order. */

import type {
  Activity,
  HubSession,
  PendingInteractionLike,
  SessionKey,
} from './types.ts'

export interface MapActivityInput {
  readonly statusAvailable: boolean
  readonly statusRunning: boolean | undefined
  readonly pendingInteraction: PendingInteractionLike | undefined
}

export interface MappedActivity {
  readonly activity: Activity
  readonly pendingKind?: string
}

/**
 * Map the native status fields without treating unknown as idle or running.
 */
export function mapActivity(input: MapActivityInput): MappedActivity {
  if (!input.statusAvailable) return { activity: 'unknown' }
  if (input.pendingInteraction !== undefined) {
    const kind = input.pendingInteraction.kind?.trim()
    return kind === undefined || kind === ''
      ? { activity: 'waiting' }
      : { activity: 'waiting', pendingKind: kind }
  }
  if (input.statusRunning === true) return { activity: 'active' }
  if (input.statusRunning === false) return { activity: 'inactive' }
  return { activity: 'unknown' }
}

export interface ActivityObservation {
  readonly generation: string
  readonly baselineSettled: boolean
  readonly runningIds: ReadonlySet<SessionKey>
  readonly observedAt: ReadonlyMap<SessionKey, number>
}

export function createActivityObservation(generation: string): ActivityObservation {
  return {
    generation,
    baselineSettled: false,
    runningIds: new Set(),
    observedAt: new Map(),
  }
}

/**
 * Advance observed running-entry times without ever writing fake start times.
 * Baseline rows stay untimed; only later entries into running receive `now`.
 */
export function advanceActivityObservation(
  previous: ActivityObservation,
  input: {
    readonly generation: string
    readonly runningIds: readonly SessionKey[]
    readonly baselineReady: boolean
    readonly now: number
  },
): ActivityObservation {
  const nextRunning = new Set(input.runningIds)

  if (previous.generation !== input.generation) {
    return {
      generation: input.generation,
      baselineSettled: input.baselineReady,
      runningIds: input.baselineReady ? nextRunning : new Set(),
      observedAt: new Map(),
    }
  }

  if (!previous.baselineSettled) {
    if (!input.baselineReady) return previous
    return {
      generation: previous.generation,
      baselineSettled: true,
      runningIds: nextRunning,
      observedAt: new Map(),
    }
  }

  if (!input.baselineReady) return previous

  const observedAt = new Map<SessionKey, number>()
  for (const id of nextRunning) {
    const existing = previous.observedAt.get(id)
    if (existing !== undefined) {
      observedAt.set(id, existing)
    } else if (!previous.runningIds.has(id)) {
      observedAt.set(id, input.now)
    }
  }

  return {
    generation: previous.generation,
    baselineSettled: true,
    runningIds: nextRunning,
    observedAt,
  }
}

function compareIds(a: HubSession, b: HubSession): number {
  if (a.id < b.id) return -1
  if (a.id > b.id) return 1
  return 0
}

function compareRunning(a: HubSession, b: HubSession): number {
  const aTime = a.activityObservedAt
  const bTime = b.activityObservedAt
  if (aTime !== undefined && bTime !== undefined) {
    if (aTime !== bTime) return bTime - aTime
    return compareIds(a, b)
  }
  if (aTime !== undefined) return -1
  if (bTime !== undefined) return 1
  return compareIds(a, b)
}

/**
 * Sort running rows: timed (newest first) before untimed baseline rows, then id.
 * Returns the original array when already ordered.
 */
export function sortRunningSessions(sessions: readonly HubSession[]): readonly HubSession[] {
  if (sessions.length < 2) return sessions
  const sorted = [...sessions].sort(compareRunning)
  return sorted.every((item, index) => item === sessions[index]) ? sessions : sorted
}
