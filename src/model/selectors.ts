/** Pure selectors over the HubSnapshot; no host access and no workspace fields. */

import { sortRunningSessions } from './activity-mapping.ts'
import type { LocalDayRange } from './local-day.ts'
import type { HubSession, HubSnapshot, HubView, SessionKey } from './types.ts'

export function selectEligible(sessions: readonly HubSession[]): readonly HubSession[] {
  const seen = new Set<SessionKey>()
  const eligible: HubSession[] = []
  for (const session of sessions) {
    if (seen.has(session.id)) continue
    if (!session.accessible || !session.navigable || session.internal || session.archived) continue
    seen.add(session.id)
    eligible.push(session)
  }
  return eligible.length === sessions.length ? sessions : eligible
}

export function selectRunning(eligible: readonly HubSession[]): readonly HubSession[] {
  const running = eligible.filter(
    session => session.activity === 'active' || session.activity === 'waiting',
  )
  return sortRunningSessions(running)
}

function compareCompletedIds(a: HubSession, b: HubSession): number {
  if (a.id < b.id) return -1
  if (a.id > b.id) return 1
  return 0
}

export function selectCompleted(
  eligible: readonly HubSession[],
  day: LocalDayRange,
): readonly HubSession[] {
  const completed: Array<HubSession & { readonly completedAt: number }> = []
  for (const session of eligible) {
    const at = session.completedAt
    if (at !== undefined && at >= day.start && at < day.end) {
      completed.push(session as HubSession & { readonly completedAt: number })
    }
  }
  return completed.sort((a, b) => (b.completedAt - a.completedAt) || compareCompletedIds(a, b))
}

function comparePinnedFallback(a: HubSession, b: HubSession): number {
  if (a.title < b.title) return -1
  if (a.title > b.title) return 1
  if (a.id < b.id) return -1
  if (a.id > b.id) return 1
  return 0
}

export function selectPinned(
  eligible: readonly HubSession[],
  nativePinOrder: readonly SessionKey[] | undefined,
): readonly HubSession[] {
  const byId = new Map(eligible.map(session => [session.id, session]))
  const seen = new Set<SessionKey>()
  const pinned: HubSession[] = []

  if (nativePinOrder !== undefined) {
    for (const id of nativePinOrder) {
      if (seen.has(id)) continue
      const session = byId.get(id)
      if (session === undefined || !session.pinned) continue
      seen.add(id)
      pinned.push(session)
    }
    return pinned
  }

  return eligible
    .filter(session => session.pinned)
    .sort(comparePinnedFallback)
}

export function selectHubView(snapshot: HubSnapshot, day: LocalDayRange): HubView {
  const eligible = selectEligible(snapshot.sessions)
  return {
    running: snapshot.statusAvailable ? selectRunning(eligible) : [],
    pinned: snapshot.pinnedAvailable ? selectPinned(eligible, snapshot.nativePinOrder) : [],
    completed: snapshot.completedAvailable ? selectCompleted(eligible, day) : [],
    runningAvailable: snapshot.statusAvailable,
    pinnedAvailable: snapshot.pinnedAvailable,
    completedAvailable: snapshot.completedAvailable,
    activeSessionId: snapshot.activeSessionId,
  }
}
