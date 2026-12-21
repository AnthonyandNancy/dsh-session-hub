import type { SessionId, SessionOrigin } from '@deepseek-ai/dsh-session'
import type {
  ISessions,
  SessionListState,
  SessionSummary,
  SessionTarget,
} from '@deepseek-ai/dsh-api-session-controller/client'
import type { IWorkspaces, WorkspaceSnapshot } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { ConnectionGeneration, ConnectionHandle, ConnectionState } from '@deepseek-ai/dsh-client-connection/client'
import type { UiWorkspace } from '@deepseek-ai/dsh-client-ui-workspace/client'
import type { SessionStatus, SessionStatusSnapshot } from '@deepseek-ai/dsh-client-ui-session-status/client'
import type { SessionPendingInteraction } from '@deepseek-ai/dsh-client-ui-session/client'
import type { HostObservable } from '@deepseek-ai/dsh-client-ui-slots/client'
import { createDiagnosticReporter } from '../../src/diagnostics.ts'
import type { HostAdapterDeps } from '../../src/adapters/host-adapter.ts'

export const sid = (value: string): SessionId => value as SessionId

export class FakeObservable<T> implements HostObservable<T> {
  private value: T
  private readonly listeners = new Set<() => void>()

  constructor(initial: T) {
    this.value = initial
  }

  readonly getSnapshot = (): T => this.value

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  set(next: T): void {
    if (Object.is(this.value, next)) return
    this.value = next
    for (const listener of Array.from(this.listeners)) listener()
  }

  get listenerCount(): number {
    return this.listeners.size
  }
}

export function summary(
  id: string,
  overrides: Partial<SessionSummary> & { readonly origin?: SessionOrigin | undefined } = {},
): SessionSummary {
  return {
    id: sid(id),
    title: overrides.title ?? id,
    displayTitle: overrides.title ?? id,
    running: false,
    retainedBy: {},
    blank: false,
    updatedAt: 0,
    ...overrides,
  }
}

export function sessionList(
  rows: readonly SessionSummary[],
  ids: readonly string[] = rows.map(row => String(row.id)),
  phase: SessionListState['phase'] = 'ready',
): SessionListState {
  const byId: Record<string, SessionSummary> = {}
  for (const row of rows) byId[String(row.id)] = row
  return {
    ids: ids.map(sid),
    byId: byId as Record<SessionId, SessionSummary>,
    phase,
    projectionsBySession: {},
  }
}

export function workspaceSnapshot(overrides: Partial<WorkspaceSnapshot> = {}): WorkspaceSnapshot {
  return {
    items: [],
    archivedSessionIds: [],
    pinnedSessionIds: [],
    state: 'idle',
    phase: 'ready',
    error: null,
    ...overrides,
  }
}

export function statusRow(
  _sessionId: string,
  overrides: Partial<SessionStatus> = {},
): SessionStatus {
  return {
    running: false,
    pendingInteraction: undefined,
    completionUnread: false,
    completionFailed: false,
    ...overrides,
  }
}

export function pending(kind: string, sessionId: string): SessionPendingInteraction {
  return { key: `${sessionId}:${kind}`, kind, sessionId: sid(sessionId) }
}

export interface FakeHost {
  readonly deps: HostAdapterDeps
  readonly sessionList: FakeObservable<SessionListState>
  readonly workspaceList: FakeObservable<WorkspaceSnapshot>
  readonly connectionState: FakeObservable<ConnectionState | undefined>
  readonly connectionGeneration: FakeObservable<ConnectionGeneration | undefined>
  readonly status: FakeObservable<SessionStatusSnapshot>
  readonly calls: {
    openSession: string[]
    pinSession: string[]
    unpinSession: string[]
    refresh: number
    refreshProjections: string[]
  }
  readonly diagnostics: string[]
  setRefreshImpl(impl: () => Promise<void>): void
  setRefreshProjectionsImpl(impl: (id: SessionId) => Promise<void>): void
  setPinImpl(impl: (id: SessionId) => Promise<void>): void
  setUnpinImpl(impl: (id: SessionId) => Promise<void>): void
  setOpenImpl(impl: (target: SessionTarget) => void): void
  connect(generationId: number, home?: string): void
  disconnect(): void
}

export function createFakeHost(): FakeHost {
  const sessionListStore = new FakeObservable<SessionListState>({
    ids: [],
    byId: {},
    phase: 'pending',
    projectionsBySession: {},
  })
  const workspaceListStore = new FakeObservable<WorkspaceSnapshot>({
    items: [],
    archivedSessionIds: [],
    pinnedSessionIds: [],
    state: 'loading',
    phase: 'pending',
    error: null,
  })
  const connectionStateStore = new FakeObservable<ConnectionState | undefined>(undefined)
  const connectionGenerationStore = new FakeObservable<ConnectionGeneration | undefined>(undefined)
  const statusStore = new FakeObservable<SessionStatusSnapshot>(new Map())

  const calls: FakeHost['calls'] = {
    openSession: [],
    pinSession: [],
    unpinSession: [],
    refresh: 0,
    refreshProjections: [],
  }
  const diagnostics: string[] = []
  const diagnosticReporter = createDiagnosticReporter(line => { diagnostics.push(line) })

  let refreshImpl: () => Promise<void> = () => Promise.resolve()
  let refreshProjectionsImpl: (id: SessionId) => Promise<void> = () => Promise.resolve()
  let pinImpl: (id: SessionId) => Promise<void> = () => Promise.resolve()
  let unpinImpl: (id: SessionId) => Promise<void> = () => Promise.resolve()
  let openImpl: (target: SessionTarget) => void = () => {}

  const sessions: Pick<ISessions, 'list' | 'refresh' | 'refreshProjections'> = {
    list: sessionListStore,
    refresh: () => {
      calls.refresh += 1
      return refreshImpl()
    },
    refreshProjections: (id) => {
      calls.refreshProjections.push(String(id))
      return refreshProjectionsImpl(id)
    },
  }
  const workspaces: Pick<IWorkspaces, 'list'> = { list: workspaceListStore }
  const connection: Pick<ConnectionHandle, 'state' | 'generation'> = {
    state: connectionStateStore,
    generation: connectionGenerationStore,
  }
  const commands: Pick<UiWorkspace, 'openSession' | 'pinSession' | 'unpinSession'> = {
    openSession: (id) => {
      calls.openSession.push(typeof id === 'string' ? id : String(id.childSessionId))
      openImpl(id)
    },
    pinSession: (id) => {
      calls.pinSession.push(String(id))
      return pinImpl(id)
    },
    unpinSession: (id) => {
      calls.unpinSession.push(String(id))
      return unpinImpl(id)
    },
  }

  return {
    deps: {
      sessions,
      workspaces,
      connection,
      commands,
      origin: 'https://test.local',
      now: () => 1000,
      diagnostics: diagnosticReporter,
    },
    sessionList: sessionListStore,
    workspaceList: workspaceListStore,
    connectionState: connectionStateStore,
    connectionGeneration: connectionGenerationStore,
    status: statusStore,
    calls,
    diagnostics,
    setRefreshImpl(impl) { refreshImpl = impl },
    setRefreshProjectionsImpl(impl) { refreshProjectionsImpl = impl },
    setPinImpl(impl) { pinImpl = impl },
    setUnpinImpl(impl) { unpinImpl = impl },
    setOpenImpl(impl) { openImpl = impl },
    connect(generationId, home = '/home/test') {
      connectionGenerationStore.set({ id: generationId, host: { home } })
      connectionStateStore.set('connected')
    },
    disconnect() {
      connectionStateStore.set('disconnected')
      connectionGenerationStore.set(undefined)
    },
  }
}

export async function flushMicrotasks(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
}
