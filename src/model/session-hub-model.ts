/** Pure Host projection to HubSnapshot. */

import { mapActivity } from './activity-mapping.ts'
import type {
  BuildHubSnapshotInput,
  HubSession,
  HubSnapshot,
  SessionKey,
} from './types.ts'

export function buildHubSnapshot(input: BuildHubSnapshotInput): HubSnapshot {
  const archived = new Set(input.archivedSessionIds ?? [])
  const pinned = new Set(input.pinnedSessionIds)
  const seen = new Set<SessionKey>()
  const sessions: HubSession[] = []

  for (const raw of input.sessions) {
    if (seen.has(raw.id)) continue
    seen.add(raw.id)

    const mapped = mapActivity({
      statusAvailable: input.statusAvailable,
      statusRunning: raw.statusRunning,
      pendingInteraction: raw.pendingInteraction,
    })
    const archivedRow = archived.has(raw.id)
    const activityObservedAt = input.observedAtBySession?.get(raw.id)
    const completedAt = raw.completion?.completedAt
    const row: HubSession = {
      id: raw.id,
      title: raw.title?.trim() ?? '',
      activity: mapped.activity,
      pinned: !archivedRow && pinned.has(raw.id),
      archived: archivedRow,
      accessible: raw.accessible !== false,
      navigable: raw.blank !== true && raw.origin !== 'subagent' && raw.origin !== 'side',
      internal: raw.origin === 'subagent',
      unread: input.statusAvailable && raw.unread === true,
      failed: input.statusAvailable && raw.failed === true,
      ...(mapped.pendingKind === undefined ? {} : { pendingKind: mapped.pendingKind }),
      ...(activityObservedAt === undefined ? {} : { activityObservedAt }),
      ...(typeof completedAt === 'number' ? { completedAt } : {}),
    }
    sessions.push(row)
  }

  return {
    generation: input.generation,
    readiness: input.readiness,
    sessions,
    ...(input.nativePinOrder === undefined ? {} : { nativePinOrder: [...input.nativePinOrder] }),
    activeSessionId: input.activeSessionId,
    statusAvailable: input.statusAvailable,
    pinnedAvailable: input.pinnedAvailable,
    completedAvailable: input.completedAvailable,
    writeBlocked: input.writeBlocked,
    pendingPinIds: [...new Set(input.pendingPinIds ?? [])],
  }
}
