/** Pure session-level model types for the Session Hub projection. */
import type { SessionHubCompletion } from '../completion-contract.ts'

export type SessionKey = string
export type TabKey = 'running' | 'completed' | 'pinned'
export type Activity = 'active' | 'waiting' | 'inactive' | 'unknown'
export type Readiness = 'loading' | 'ready' | 'stale' | 'error'

export interface PendingInteractionLike {
  readonly kind?: string | undefined
}

/**
 * One flat Session row. Workspace/project/path fields are intentionally absent.
 */
export interface HubSession {
  readonly id: SessionKey
  /** Durable title (trimmed); an empty string is localized as Untitled by the UI. */
  readonly title: string
  readonly activity: Activity
  readonly pendingKind?: string
  /** Generation-local observation time used only for stable Running ordering. */
  readonly activityObservedAt?: number
  /** Latest normally completed turn recorded by the Host; independent of activity. */
  readonly completedAt?: number
  readonly pinned: boolean
  readonly archived: boolean
  readonly accessible: boolean
  readonly navigable: boolean
  readonly internal: boolean
  readonly unread: boolean
  readonly failed: boolean
}

export interface HubSnapshot {
  readonly generation: string
  readonly readiness: Readiness
  readonly sessions: readonly HubSession[]
  readonly nativePinOrder?: readonly SessionKey[]
  readonly activeSessionId: SessionKey | null
  readonly statusAvailable: boolean
  readonly pinnedAvailable: boolean
  readonly completedAvailable: boolean
  readonly writeBlocked: boolean
  readonly pendingPinIds: readonly SessionKey[]
}

export interface HubView {
  readonly running: readonly HubSession[]
  readonly pinned: readonly HubSession[]
  readonly completed: readonly HubSession[]
  readonly runningAvailable: boolean
  readonly pinnedAvailable: boolean
  readonly completedAvailable: boolean
  readonly activeSessionId: SessionKey | null
}

/** UI-level alias for one flat Session row. */
export type SessionRow = HubSession

/** Raw session facts projected by the HostAdapter before status mapping. */
export interface RawSessionInput {
  readonly id: SessionKey
  readonly title?: string | undefined
  readonly origin?: string | undefined
  readonly completion?: SessionHubCompletion | undefined
  readonly blank: boolean
  readonly statusRunning?: boolean | undefined
  readonly pendingInteraction?: PendingInteractionLike | undefined
  readonly unread?: boolean | undefined
  readonly failed?: boolean | undefined
  readonly accessible?: boolean | undefined
}

export interface BuildHubSnapshotInput {
  readonly generation: string
  readonly readiness: Readiness
  readonly sessions: readonly RawSessionInput[]
  readonly pinnedSessionIds: readonly SessionKey[]
  readonly archivedSessionIds?: readonly SessionKey[] | undefined
  readonly nativePinOrder?: readonly SessionKey[] | undefined
  readonly activeSessionId: SessionKey | null
  readonly statusAvailable: boolean
  readonly pinnedAvailable: boolean
  readonly completedAvailable: boolean
  readonly writeBlocked: boolean
  readonly pendingPinIds?: readonly SessionKey[] | undefined
  readonly observedAtBySession?: ReadonlyMap<SessionKey, number> | undefined
}
