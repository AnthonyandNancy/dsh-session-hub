/** The single Host-facing adapter for the Session Hub plugin. */

import type { Context } from '@deepseek-ai/cordis'
import type {
  ISessions,
  SessionListState,
  SessionSummary,
} from '@deepseek-ai/dsh-api-session-controller/client'
import type { IWorkspaces, WorkspaceSnapshot } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type {
  ConnectionGeneration,
  ConnectionHandle,
  ConnectionState,
} from '@deepseek-ai/dsh-client-connection/client'
import type { HostObservable } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { SessionStatusSnapshot } from '@deepseek-ai/dsh-client-ui-session-status/client'
import type { UiWorkspace } from '@deepseek-ai/dsh-client-ui-workspace/client'
import type { SessionId } from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import type { DiagnosticReporter } from '../diagnostics.ts'
import {
  SESSION_HUB_COMPLETION_KEY,
  isSessionHubCompletion,
  type SessionHubCompletion,
} from '../completion-contract.ts'
import {
  advanceActivityObservation,
  createActivityObservation,
  mapActivity,
  type ActivityObservation,
} from '../model/activity-mapping.ts'
import { localDayRange } from '../model/local-day.ts'
import { selectEligible } from '../model/selectors.ts'
import { buildHubSnapshot } from '../model/session-hub-model.ts'
import type {
  HubSession,
  HubSnapshot,
  PendingInteractionLike,
  RawSessionInput,
  Readiness,
  SessionKey,
} from '../model/types.ts'

export interface HostAdapterDeps {
  readonly sessions: Pick<ISessions, 'list' | 'refresh' | 'refreshProjections'>
  readonly workspaces: Pick<IWorkspaces, 'list'>
  readonly connection: Pick<ConnectionHandle, 'state' | 'generation'>
  readonly commands: Pick<UiWorkspace, 'openSession' | 'pinSession' | 'unpinSession'>
  readonly now?: (() => number) | undefined
  readonly origin?: string | undefined
  readonly diagnostics?: DiagnosticReporter | undefined
}

export type HubCommandErrorCode = 'stale' | 'pending' | 'not-found' | 'archived' | 'failed'

export class HubCommandError extends Error {
  override readonly name = 'HubCommandError'
  readonly code: HubCommandErrorCode

  constructor(code: HubCommandErrorCode) {
    super(`dsh-session-hub: ${code}`)
    this.code = code
  }
}

export interface HubHostAdapter extends HostObservable<HubSnapshot> {
  getSnapshot(): HubSnapshot
  subscribe(listener: () => void): () => void
  openSession(id: SessionKey): Promise<void>
  setPinned(id: SessionKey, desired: boolean): Promise<void>
  /**
   * Attach or detach the optional Session status source.
   * @returns disposer that detaches only this attachment.
   */
  attachStatusSource(source: HostObservable<SessionStatusSnapshot> | undefined): () => void
  dispose(): void
}

const EMPTY_SNAPSHOT: HubSnapshot = {
  generation: 'none',
  readiness: 'loading',
  sessions: [],
  activeSessionId: null,
  statusAvailable: false,
  pinnedAvailable: false,
  completedAvailable: false,
  writeBlocked: true,
  pendingPinIds: [],
}

function domainFingerprint(origin: string | undefined, home: string): string {
  return `${origin ?? ''}\u0000${home}`
}

function stringArraysEqual(
  left: readonly string[] | undefined,
  right: readonly string[] | undefined,
): boolean {
  if (left === right) return true
  if (left === undefined || right === undefined) return false
  return left.length === right.length && left.every((value, index) => value === right[index])
}

function sameSession(left: HubSession, right: HubSession): boolean {
  return left.id === right.id
    && left.title === right.title
    && left.activity === right.activity
    && left.pendingKind === right.pendingKind
    && left.activityObservedAt === right.activityObservedAt
    && left.completedAt === right.completedAt
    && left.pinned === right.pinned
    && left.archived === right.archived
    && left.accessible === right.accessible
    && left.navigable === right.navigable
    && left.internal === right.internal
    && left.unread === right.unread
    && left.failed === right.failed
}

function sameSnapshot(left: HubSnapshot, right: HubSnapshot): boolean {
  return left.generation === right.generation
    && left.readiness === right.readiness
    && left.sessions === right.sessions
    && stringArraysEqual(left.nativePinOrder, right.nativePinOrder)
    && left.activeSessionId === right.activeSessionId
    && left.statusAvailable === right.statusAvailable
    && left.pinnedAvailable === right.pinnedAvailable
    && left.completedAvailable === right.completedAvailable
    && left.writeBlocked === right.writeBlocked
    && stringArraysEqual(left.pendingPinIds, right.pendingPinIds)
}

function stabiliseSnapshot(previous: HubSnapshot, next: HubSnapshot): HubSnapshot {
  const previousById = new Map(previous.sessions.map(session => [session.id, session]))
  const sessions = next.sessions.map((session) => {
    const existing = previousById.get(session.id)
    return existing !== undefined && sameSession(existing, session) ? existing : session
  })
  const sameSessions = previous.sessions.length === sessions.length
    && sessions.every((session, index) => session === previous.sessions[index])
  const nativePinOrder = next.nativePinOrder === undefined
    ? undefined
    : previous.nativePinOrder !== undefined && stringArraysEqual(previous.nativePinOrder, next.nativePinOrder)
      ? previous.nativePinOrder
      : next.nativePinOrder
  const pendingPinIds = stringArraysEqual(previous.pendingPinIds, next.pendingPinIds)
    ? previous.pendingPinIds
    : next.pendingPinIds

  return {
    generation: next.generation,
    readiness: next.readiness,
    sessions: sameSessions ? previous.sessions : sessions,
    ...(nativePinOrder === undefined ? {} : { nativePinOrder }),
    activeSessionId: next.activeSessionId,
    statusAvailable: next.statusAvailable,
    pinnedAvailable: next.pinnedAvailable,
    completedAvailable: next.completedAvailable,
    writeBlocked: next.writeBlocked,
    pendingPinIds,
  }
}

function deriveActiveSessionId(list: SessionListState | undefined): SessionKey | null {
  if (list === undefined) return null
  const initial: SessionSummary | undefined = Object.values(list.byId)
    .find(row => (row.retainedBy.mainView ?? 0) > 0)
  if (initial === undefined) return null
  let current: SessionSummary = initial

  const seen = new Set<SessionKey>()
  while (
    (current.origin === 'subagent' || current.origin === 'side')
    && current.parentId !== undefined
    && !seen.has(String(current.id))
  ) {
    seen.add(String(current.id))
    const parentId: SessionId = current.parentId
    const parent: SessionSummary | undefined = list.byId[parentId]
    if (parent === undefined) break
    current = parent
  }
  return String(current.id)
}

function projectRawSessions(
  list: SessionListState | undefined,
  status: SessionStatusSnapshot | undefined,
  statusAvailable: boolean,
): RawSessionInput[] {
  if (list === undefined) return []
  const sessions: RawSessionInput[] = []
  for (const rawId of list.ids) {
    const row = list.byId[rawId]
    if (row === undefined) continue
    const current = statusAvailable ? status?.get(rawId) : undefined
    const projectedCompletion = row.projectionValues?.[SESSION_HUB_COMPLETION_KEY]
    const completion: SessionHubCompletion | undefined = isSessionHubCompletion(projectedCompletion)
      ? projectedCompletion
      : undefined
    const pendingInteraction: PendingInteractionLike | undefined = current?.pendingInteraction
    sessions.push({
      id: String(rawId),
      title: row.title,
      origin: row.origin,
      ...(completion === undefined ? {} : { completion }),
      blank: row.blank,
      statusRunning: current?.running,
      pendingInteraction,
      unread: current?.completionUnread,
      failed: current?.completionFailed,
      accessible: true,
    })
  }
  return sessions
}

function deriveRunningIds(
  list: SessionListState | undefined,
  status: SessionStatusSnapshot | undefined,
): SessionKey[] {
  if (list === undefined || status === undefined) return []
  const running: SessionKey[] = []
  for (const rawId of list.ids) {
    const current = status.get(rawId)
    const mapped = mapActivity({
      statusAvailable: true,
      statusRunning: current?.running,
      pendingInteraction: current?.pendingInteraction,
    })
    if (mapped.activity === 'active' || mapped.activity === 'waiting') running.push(String(rawId))
  }
  return running
}

/** Old, archived, and internal rows cannot contribute a completion today. */
function needsCompletionProjection(
  row: SessionSummary,
  dayStart: number,
  archived: ReadonlySet<string>,
): boolean {
  if (row.blank || row.origin === 'subagent' || row.origin === 'side') return false
  if (archived.has(String(row.id))) return false
  return row.running || row.updatedAt >= dayStart
}

/** Known facts stay authoritative; only today-relevant rows without a value block Completed. */
function completionsCovered(
  list: SessionListState | undefined,
  dayStart: number,
  archived: ReadonlySet<string>,
): boolean {
  if (list === undefined) return false
  return list.ids.every((rawId) => {
    const row = list.byId[rawId]
    if (row === undefined) return true
    if (isSessionHubCompletion(row.projectionValues?.[SESSION_HUB_COMPLETION_KEY])) return true
    return !needsCompletionProjection(row, dayStart, archived)
  })
}

function nextMissingCompletionId(
  list: SessionListState | undefined,
  attempted: ReadonlySet<SessionKey>,
  dayStart: number,
  archived: ReadonlySet<string>,
): SessionId | undefined {
  if (list === undefined) return undefined
  for (const rawId of list.ids) {
    const id = String(rawId)
    if (attempted.has(id)) continue
    const row = list.byId[rawId]
    if (row === undefined) continue
    if (isSessionHubCompletion(row.projectionValues?.[SESSION_HUB_COMPLETION_KEY])) continue
    if (needsCompletionProjection(row, dayStart, archived)) return rawId
  }
  return undefined
}

/**
 * Create the Host adapter over the target DSH 0.3.0 client services.
 */
export function createHostAdapter(deps: HostAdapterDeps): HubHostAdapter {
  const now = deps.now ?? (() => Date.now())
  const diagnostics = deps.diagnostics
  let disposed = false
  let scheduled = false

  const listeners = new Set<() => void>()
  const pendingPins = new Map<SessionKey, symbol>()

  let currentSnapshot: HubSnapshot = EMPTY_SNAPSHOT
  let displaySessionList: SessionListState | undefined
  let displayWorkspace: WorkspaceSnapshot | undefined
  let displayStatus: SessionStatusSnapshot | undefined
  let hasTrustedSessionData = false
  let hasTrustedWorkspaceData = false
  let statusSource: HostObservable<SessionStatusSnapshot> | undefined
  let statusUnsubscribe: (() => void) | undefined
  let statusToken: symbol | undefined
  let observation: ActivityObservation = createActivityObservation('none')
  let lastStatusAvailable = false
  let completionRefreshGeneration: string | undefined
  let completionRefreshToken: symbol | undefined
  const completionRefreshAttempted = new Set<SessionKey>()

  let activeGenerationId: number | undefined
  let domain: string | undefined
  let generationKey = 'none'
  let hasObservedGeneration = false
  let generationEpoch = 0
  let commandEpoch = 0
  let awaitingSessionBaseline = false
  let awaitingWorkspaceBaseline = false

  function notifyListeners(): void {
    for (const listener of Array.from(listeners)) {
      try {
        listener()
      } catch {
        // A subscriber failure must not break the adapter or other listeners.
      }
    }
  }

  function clearTrustedData(): void {
    displaySessionList = undefined
    displayWorkspace = undefined
    displayStatus = undefined
    hasTrustedSessionData = false
    hasTrustedWorkspaceData = false
    lastStatusAvailable = false
  }

  function onGenerationChange(): void {
    if (disposed) return
    const next: ConnectionGeneration | undefined = deps.connection.generation.getSnapshot()
    if (next === undefined || next.id === activeGenerationId) {
      scheduleRecompute()
      return
    }

    const nextDomain = domainFingerprint(deps.origin, next.host.home)
    if (!hasObservedGeneration) {
      hasObservedGeneration = true
      activeGenerationId = next.id
      domain = nextDomain
      generationKey = `g:${next.id}`
      scheduleRecompute()
      return
    }

    const domainChanged = domain !== undefined && domain !== nextDomain
    generationEpoch += 1
    commandEpoch += 1
    pendingPins.clear()
    awaitingSessionBaseline = true
    awaitingWorkspaceBaseline = true
    activeGenerationId = next.id
    domain = nextDomain
    generationKey = `g:${next.id}`

    if (domainChanged) {
      clearTrustedData()
      observation = createActivityObservation(generationKey)
    }

    const epoch = generationEpoch
    try {
      const refresh = deps.sessions.refresh()
      Promise.resolve(refresh).then(
        () => {
          if (disposed || epoch !== generationEpoch) return
          if (deps.connection.state.getSnapshot() !== 'connected') return
          awaitingSessionBaseline = false
          if (awaitingWorkspaceBaseline) {
            const workspace = deps.workspaces.list.getSnapshot()
            if (workspace.phase === 'ready' && workspace.state !== 'loading') {
              awaitingWorkspaceBaseline = false
            }
          }
          recomputeNow()
        },
        () => {
          if (disposed || epoch !== generationEpoch) return
          diagnostics?.report('REFRESH_FAILED')
          scheduleRecompute()
        },
      )
    } catch {
      diagnostics?.report('REFRESH_FAILED')
    }
    scheduleRecompute()
  }

  function onConnectionStateChange(): void {
    if (disposed) return
    if (deps.connection.state.getSnapshot() !== 'connected') {
      commandEpoch += 1
      pendingPins.clear()
    }
    scheduleRecompute()
  }

  function onWorkspaceChange(): void {
    if (disposed) return
    if (awaitingWorkspaceBaseline) {
      const workspace = deps.workspaces.list.getSnapshot()
      if (workspace.phase === 'ready' && workspace.state !== 'loading') {
        awaitingWorkspaceBaseline = false
      }
    }
    scheduleRecompute()
  }

  function scheduleRecompute(): void {
    if (disposed || scheduled) return
    scheduled = true
    queueMicrotask(() => {
      scheduled = false
      if (!disposed) recomputeNow()
    })
  }

  function requestMissingCompletions(
    sessionReady: boolean,
    dayStart: number,
    archived: ReadonlySet<string>,
  ): void {
    if (!sessionReady || displaySessionList === undefined) return
    if (completionRefreshGeneration !== generationKey) {
      completionRefreshGeneration = generationKey
      completionRefreshToken = undefined
      completionRefreshAttempted.clear()
    }
    if (completionRefreshToken !== undefined) return
    const rawId = nextMissingCompletionId(displaySessionList, completionRefreshAttempted, dayStart, archived)
    if (rawId === undefined) return
    const token = Symbol(String(rawId))
    completionRefreshAttempted.add(String(rawId))
    completionRefreshToken = token
    void Promise.resolve()
      .then(() => deps.sessions.refreshProjections(rawId))
      .catch(() => {
        // Availability stays false; do not log session data or retry within this generation.
      })
      .finally(() => {
        if (disposed || completionRefreshToken !== token) return
        completionRefreshToken = undefined
        scheduleRecompute()
      })
  }

  function recomputeNow(): void {
    if (disposed) return

    const generation = deps.connection.generation.getSnapshot()
    const connectionState: ConnectionState | undefined = deps.connection.state.getSnapshot()
    const rawSessionList = deps.sessions.list.getSnapshot()
    const rawWorkspace = deps.workspaces.list.getSnapshot()
    const statusAvailable = statusSource !== undefined
    const connectionReady = connectionState === 'connected' && generation !== undefined
    const sessionReady = connectionReady
      && rawSessionList.phase === 'ready'
      && !awaitingSessionBaseline
    const workspaceReady = connectionReady
      && rawWorkspace.phase === 'ready'
      && rawWorkspace.state === 'idle'
      && !awaitingWorkspaceBaseline
    const workspaceTerminalError = rawWorkspace.phase === 'ready' && rawWorkspace.state === 'error'

    if (sessionReady) {
      displaySessionList = rawSessionList
      displayStatus = statusAvailable ? statusSource?.getSnapshot() : undefined
      hasTrustedSessionData = true
    } else if (!statusAvailable) {
      displayStatus = undefined
    }

    if (workspaceReady) {
      displayWorkspace = rawWorkspace
      hasTrustedWorkspaceData = true
    }

    const pinnedAvailable = workspaceTerminalError
      ? false
      : (workspaceReady || hasTrustedWorkspaceData)

    let readiness: Readiness
    if (sessionReady) {
      if (workspaceTerminalError || workspaceReady) readiness = 'ready'
      else readiness = hasTrustedWorkspaceData ? 'stale' : 'loading'
    } else {
      readiness = hasTrustedSessionData ? 'stale' : 'loading'
    }

    const writeBlocked = !connectionReady || !sessionReady || !workspaceReady

    let observedAtBySession: ReadonlyMap<SessionKey, number> = observation.observedAt
    if (statusAvailable && sessionReady) {
      const runningIds = deriveRunningIds(displaySessionList, displayStatus)
      const base = (!lastStatusAvailable || observation.generation !== generationKey)
        ? createActivityObservation(generationKey)
        : observation
      observation = advanceActivityObservation(base, {
        generation: generationKey,
        runningIds,
        baselineReady: true,
        now: now(),
      })
      observedAtBySession = observation.observedAt
    }
    lastStatusAvailable = statusAvailable

    const sessions = projectRawSessions(displaySessionList, displayStatus, statusAvailable)
    const completionDayStart = localDayRange(now()).start
    const archivedIds = new Set((displayWorkspace?.archivedSessionIds ?? []).map(String))
    const activeSessionId = deriveActiveSessionId(displaySessionList)
    const nativePinOrder = pinnedAvailable && displayWorkspace !== undefined
      ? displayWorkspace.pinnedSessionIds.map(String)
      : undefined

    const next = buildHubSnapshot({
      generation: generationKey,
      readiness,
      sessions,
      pinnedSessionIds: displayWorkspace?.pinnedSessionIds.map(String) ?? [],
      archivedSessionIds: displayWorkspace?.archivedSessionIds.map(String) ?? [],
      ...(nativePinOrder === undefined ? {} : { nativePinOrder }),
      activeSessionId,
      statusAvailable,
      pinnedAvailable,
      completedAvailable: hasTrustedSessionData
        && completionsCovered(displaySessionList, completionDayStart, archivedIds),
      writeBlocked,
      pendingPinIds: [...pendingPins.keys()],
      observedAtBySession,
    })
    const candidate = stabiliseSnapshot(currentSnapshot, next)
    requestMissingCompletions(sessionReady, completionDayStart, archivedIds)
    if (sameSnapshot(currentSnapshot, candidate)) return
    currentSnapshot = candidate
    notifyListeners()
  }

  function attachStatusSource(source: HostObservable<SessionStatusSnapshot> | undefined): () => void {
    if (disposed) return () => {}
    statusUnsubscribe?.()
    const token = Symbol('status-source')
    statusToken = token
    statusSource = source
    statusUnsubscribe = source?.subscribe(scheduleRecompute)
    scheduleRecompute()
    return () => {
      if (disposed || statusToken !== token) return
      statusToken = undefined
      statusUnsubscribe?.()
      statusUnsubscribe = undefined
      statusSource = undefined
      scheduleRecompute()
    }
  }

  async function openSession(id: SessionKey): Promise<void> {
    if (disposed) throw new HubCommandError('failed')
    recomputeNow()
    const eligible = selectEligible(currentSnapshot.sessions)
    if (!eligible.some(session => session.id === id)) {
      const archived = currentSnapshot.sessions.find(session => session.id === id)?.archived === true
      throw new HubCommandError(archived ? 'archived' : 'not-found')
    }
    try {
      deps.commands.openSession(id as SessionId)
    } catch {
      diagnostics?.report('NAV_FAILED')
      throw new HubCommandError('failed')
    }
  }

  async function setPinned(id: SessionKey, desired: boolean): Promise<void> {
    if (disposed) throw new HubCommandError('failed')
    recomputeNow()
    const snapshot = currentSnapshot
    const current = snapshot.sessions.find(session => session.id === id)
    if ((current?.pinned === true) === desired) return
    if (snapshot.writeBlocked) throw new HubCommandError('stale')
    if (pendingPins.has(id)) throw new HubCommandError('pending')
    if (!selectEligible(snapshot.sessions).some(session => session.id === id)) {
      throw new HubCommandError(current?.archived === true ? 'archived' : 'not-found')
    }

    const token = Symbol(id)
    const epoch = generationEpoch
    const mutationEpoch = commandEpoch
    pendingPins.set(id, token)
    recomputeNow()

    try {
      if (desired) await deps.commands.pinSession(id as SessionId)
      else await deps.commands.unpinSession(id as SessionId)
    } catch {
      if (disposed || epoch !== generationEpoch || mutationEpoch !== commandEpoch) return
      if (pendingPins.get(id) === token) pendingPins.delete(id)
      recomputeNow()
      diagnostics?.report('PIN_FAILED')
      throw new HubCommandError('failed')
    }

    if (disposed || epoch !== generationEpoch || mutationEpoch !== commandEpoch) return
    if (pendingPins.get(id) === token) pendingPins.delete(id)
    diagnostics?.reset('PIN_FAILED')
    recomputeNow()
  }

  function dispose(): void {
    if (disposed) return
    disposed = true
    unsubscribers.forEach(unsubscribe => { unsubscribe() })
    unsubscribers.length = 0
    statusUnsubscribe?.()
    statusUnsubscribe = undefined
    statusSource = undefined
    statusToken = undefined
    completionRefreshToken = undefined
    completionRefreshAttempted.clear()
    pendingPins.clear()
    listeners.clear()
    generationEpoch += 1
    commandEpoch += 1
  }

  const unsubscribers: Array<() => void> = []

  const initialGeneration = deps.connection.generation.getSnapshot()
  if (initialGeneration !== undefined) {
    activeGenerationId = initialGeneration.id
    domain = domainFingerprint(deps.origin, initialGeneration.host.home)
    generationKey = `g:${initialGeneration.id}`
    hasObservedGeneration = true
  }

  unsubscribers.push(
    deps.sessions.list.subscribe(scheduleRecompute),
    deps.workspaces.list.subscribe(onWorkspaceChange),
    deps.connection.state.subscribe(onConnectionStateChange),
    deps.connection.generation.subscribe(onGenerationChange),
  )
  recomputeNow()

  return {
    getSnapshot(): HubSnapshot {
      return currentSnapshot
    },
    subscribe(listener: () => void): () => void {
      if (disposed) return () => {}
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    openSession,
    setPinned,
    attachStatusSource,
    dispose,
  }
}

/**
 * Resolve the production Host services from a Cordis client context.
 * Optional status wiring is intentionally handled by the caller through `ctx.inject`.
 */
export function hostAdapterDepsFromContext(
  ctx: Context,
  diagnostics?: DiagnosticReporter,
): HostAdapterDeps {
  const connection = ctx.get('connection') as ConnectionHandle | undefined
  if (connection === undefined) {
    throw new Error('dsh-session-hub: connection service unavailable')
  }
  const origin = typeof globalThis.location === 'object' && globalThis.location !== null
    ? globalThis.location.origin
    : undefined
  return {
    sessions: ctx.sessions,
    workspaces: ctx.workspaces,
    connection,
    commands: ctx.uiWorkspace,
    ...(origin === undefined ? {} : { origin }),
    ...(diagnostics === undefined ? {} : { diagnostics }),
  }
}
