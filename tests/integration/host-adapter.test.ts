import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHostAdapter, HubCommandError, type HubHostAdapter } from '../../src/adapters/host-adapter.ts'
import { localDayRange } from '../../src/model/local-day.ts'
import { selectHubView } from '../../src/model/selectors.ts'
import {
  createFakeHost,
  flushMicrotasks,
  pending,
  sessionList,
  sid,
  statusRow,
  summary,
  workspaceSnapshot,
  type FakeHost,
} from '../helpers/fake-host.ts'

const DAY = localDayRange(new Date(2026, 11, 21, 12).getTime())
const EMPTY_COMPLETION = { sessionHubCompletion: { completedAt: null } }

function readyHost(overrides: Partial<Parameters<FakeHost['workspaceList']['set']>[0]> = {}): FakeHost {
  const host = createFakeHost()
  host.connect(1, '/home/a')
  host.sessionList.set(sessionList([
    summary('s1', { title: 'Alpha', running: true, projectionValues: EMPTY_COMPLETION }),
    summary('s2', { title: 'Beta', projectionValues: EMPTY_COMPLETION }),
  ]))
  host.workspaceList.set(workspaceSnapshot(overrides))
  host.status.set(new Map([
    [sid('s1'), statusRow('s1', { running: true })],
    [sid('s2'), statusRow('s2', { running: false })],
  ]))
  return host
}

async function withAdapter(host: FakeHost, fn: (adapter: HubHostAdapter) => Promise<void> | void): Promise<void> {
  const adapter = createHostAdapter(host.deps)
  try {
    await fn(adapter)
  } finally {
    adapter.dispose()
  }
}

test('initial projection becomes ready and exposes running/pinned overlap', async () => {
  const host = readyHost({
    pinnedSessionIds: [sid('s2'), sid('s1')],
  })
  await withAdapter(host, async adapter => {
    adapter.attachStatusSource(host.status)
    await flushMicrotasks()
    const snapshot = adapter.getSnapshot()
    assert.equal(snapshot.generation, 'g:1')
    assert.equal(snapshot.readiness, 'ready')
    assert.equal(snapshot.writeBlocked, false)
    assert.equal(snapshot.statusAvailable, true)
    assert.equal(snapshot.pinnedAvailable, true)
    const view = selectHubView(snapshot, DAY)
    assert.deepEqual(view.running.map(row => row.id), ['s1'])
    assert.deepEqual(view.pinned.map(row => row.id), ['s2', 's1'])
  })
})

test('activeSessionId resolves mainView and walks subagent/side parents', async () => {
  const host = createFakeHost()
  host.connect(1)
  host.sessionList.set(sessionList([
    summary('parent'),
    summary('child', { origin: 'subagent', parentId: sid('parent'), retainedBy: { mainView: 1 } }),
  ]))
  host.workspaceList.set(workspaceSnapshot())
  await withAdapter(host, async adapter => {
    await flushMicrotasks()
    assert.equal(adapter.getSnapshot().activeSessionId, 'parent')
    host.sessionList.set(sessionList([
      summary('ordinary', { retainedBy: { mainView: 1 } }),
    ]))
    await flushMicrotasks()
    assert.equal(adapter.getSnapshot().activeSessionId, 'ordinary')
  })
})

test('optional status source attaches and detaches without blocking pinned rows', async () => {
  const host = readyHost({ pinnedSessionIds: [sid('s2')] })
  await withAdapter(host, async adapter => {
    await flushMicrotasks()
    assert.equal(adapter.getSnapshot().statusAvailable, false)
    assert.deepEqual(selectHubView(adapter.getSnapshot(), DAY).running, [])
    assert.deepEqual(selectHubView(adapter.getSnapshot(), DAY).pinned.map(row => row.id), ['s2'])

    const detach = adapter.attachStatusSource(host.status)
    await flushMicrotasks()
    assert.equal(adapter.getSnapshot().statusAvailable, true)
    assert.deepEqual(selectHubView(adapter.getSnapshot(), DAY).running.map(row => row.id), ['s1'])

    detach()
    await flushMicrotasks()
    assert.equal(adapter.getSnapshot().statusAvailable, false)
    assert.deepEqual(selectHubView(adapter.getSnapshot(), DAY).running, [])
    assert.equal(host.status.listenerCount, 0)
  })
})

test('pending interaction marks waiting and contributes to running', async () => {
  const host = readyHost()
  host.status.set(new Map([
    [sid('s1'), statusRow('s1', { running: false, pendingInteraction: pending('approval', 's1') })],
    [sid('s2'), statusRow('s2')],
  ]))
  await withAdapter(host, async adapter => {
    adapter.attachStatusSource(host.status)
    await flushMicrotasks()
    const row = adapter.getSnapshot().sessions.find(item => item.id === 's1')
    assert.ok(row)
    assert.equal(row.activity, 'waiting')
    assert.equal(row.pendingKind, 'approval')
    assert.deepEqual(selectHubView(adapter.getSnapshot(), DAY).running.map(item => item.id), ['s1'])
  })
})

test('archive and rename increments update projection without workspace fields', async () => {
  const host = readyHost({ pinnedSessionIds: [sid('s1'), sid('s2')] })
  await withAdapter(host, async adapter => {
    await flushMicrotasks()
    host.workspaceList.set(workspaceSnapshot({
      pinnedSessionIds: [sid('s2')],
      archivedSessionIds: [sid('s1')],
    }))
    host.sessionList.set(sessionList([
      summary('s1', { title: 'Archived', running: false }),
      summary('s2', { title: 'Beta renamed' }),
    ]))
    await flushMicrotasks()
    const snapshot = adapter.getSnapshot()
    assert.equal(snapshot.sessions.find(row => row.id === 's1')?.archived, true)
    const view = selectHubView(snapshot, DAY)
    assert.deepEqual(view.running, [])
    assert.deepEqual(view.pinned.map(row => row.id), ['s2'])
    assert.equal(view.pinned[0]?.title, 'Beta renamed')
    for (const row of snapshot.sessions) {
      assert.equal(Object.hasOwn(row, 'workspaceId'), false)
      assert.equal(Object.hasOwn(row, 'cwd'), false)
      assert.equal(Object.hasOwn(row, 'displayTitle'), false)
    }
  })
})

test('disconnect keeps trusted rows stale, blocks writes, and reconnecting rebuilds', async () => {
  const host = readyHost({ pinnedSessionIds: [sid('s1')] })
  let resolveRefresh: (() => void) | undefined
  host.setRefreshImpl(() => new Promise<void>(resolve => { resolveRefresh = resolve }))
  await withAdapter(host, async adapter => {
    await flushMicrotasks()
    adapter.attachStatusSource(host.status)
    await flushMicrotasks()
    host.disconnect()
    await flushMicrotasks()
    let snapshot = adapter.getSnapshot()
    assert.equal(snapshot.readiness, 'stale')
    assert.equal(snapshot.writeBlocked, true)
    assert.deepEqual(snapshot.sessions.map(row => row.id), ['s1', 's2'])
    await assert.rejects(
      adapter.setPinned('s1', false),
      (error: unknown) => error instanceof HubCommandError && error.code === 'stale',
    )
    assert.deepEqual(host.calls.unpinSession, [])

    host.sessionList.set(sessionList([
      summary('s1', { title: 'Alpha updated', running: true }),
      summary('s3', { title: 'Gamma', running: false }),
    ]))
    host.workspaceList.set(workspaceSnapshot({ state: 'loading', pinnedSessionIds: [sid('s3')] }))
    host.connect(2, '/home/a')
    await flushMicrotasks()
    snapshot = adapter.getSnapshot()
    assert.equal(snapshot.readiness, 'stale')
    assert.equal(host.calls.refresh, 1)

    host.workspaceList.set(workspaceSnapshot({ pinnedSessionIds: [sid('s3')] }))
    resolveRefresh?.()
    await flushMicrotasks()
    await flushMicrotasks()
    adapter.attachStatusSource(host.status)
    await flushMicrotasks()
    snapshot = adapter.getSnapshot()
    assert.equal(snapshot.readiness, 'ready')
    assert.deepEqual(snapshot.sessions.map(row => row.id).sort(), ['s1', 's3'])
    assert.equal(snapshot.pendingPinIds.length, 0)
  })
})

test('domain fingerprint change immediately clears old domain data', async () => {
  const host = readyHost({ pinnedSessionIds: [sid('s1')] })
  let resolveRefresh: (() => void) | undefined
  host.setRefreshImpl(() => new Promise<void>(resolve => { resolveRefresh = resolve }))
  await withAdapter(host, async adapter => {
    adapter.attachStatusSource(host.status)
    await flushMicrotasks()
    assert.equal(adapter.getSnapshot().sessions.length, 2)
    host.disconnect()
    await flushMicrotasks()
    host.connect(2, '/home/other')
    await flushMicrotasks()
    let snapshot = adapter.getSnapshot()
    assert.equal(snapshot.readiness, 'loading')
    assert.deepEqual(snapshot.sessions, [])
    assert.equal(snapshot.activeSessionId, null)
    assert.equal(snapshot.pinnedAvailable, false)

    host.sessionList.set(sessionList([summary('new-session', { title: 'New domain' })]))
    host.workspaceList.set(workspaceSnapshot({ pinnedSessionIds: [] }))
    resolveRefresh?.()
    await flushMicrotasks()
    await flushMicrotasks()
    snapshot = adapter.getSnapshot()
    assert.equal(snapshot.readiness, 'ready')
    assert.deepEqual(snapshot.sessions.map(row => row.id), ['new-session'])
  })
})

test('pin command is optimistic-free, single-flight, and ignores old-generation completion', async () => {
  const host = readyHost({ pinnedSessionIds: [] })
  let resolvePin: (() => void) | undefined
  host.setPinImpl(() => new Promise<void>(resolve => { resolvePin = resolve }))
  await withAdapter(host, async adapter => {
    adapter.attachStatusSource(host.status)
    await flushMicrotasks()
    const pinPromise = adapter.setPinned('s2', true)
    await flushMicrotasks()
    let snapshot = adapter.getSnapshot()
    assert.deepEqual(host.calls.pinSession, ['s2'])
    assert.deepEqual(snapshot.pendingPinIds, ['s2'])
    assert.equal(snapshot.sessions.find(row => row.id === 's2')?.pinned, false)
    await assert.rejects(
      adapter.setPinned('s2', true),
      (error: unknown) => error instanceof HubCommandError && error.code === 'pending',
    )
    assert.deepEqual(host.calls.pinSession, ['s2'])

    host.disconnect()
    await flushMicrotasks()
    host.connect(2, '/home/a')
    host.sessionList.set(sessionList([
      summary('s1', { running: true }),
      summary('s2'),
    ]))
    host.workspaceList.set(workspaceSnapshot({ pinnedSessionIds: [] }))
    adapter.attachStatusSource(host.status)
    await flushMicrotasks()
    resolvePin?.()
    await pinPromise.catch(() => {})
    await flushMicrotasks()
    snapshot = adapter.getSnapshot()
    assert.deepEqual(snapshot.pendingPinIds, [])
    assert.equal(snapshot.sessions.find(row => row.id === 's2')?.pinned, false)
  })
})

test('pin no-op when desired matches latest and failures produce generic errors', async () => {
  const host = readyHost({ pinnedSessionIds: [sid('s1')] })
  host.setUnpinImpl(() => Promise.reject(new Error('secret detail must not leak')))
  await withAdapter(host, async adapter => {
    await flushMicrotasks()
    await adapter.setPinned('s1', true)
    assert.deepEqual(host.calls.pinSession, [])
    await assert.rejects(
      adapter.setPinned('s1', false),
      (error: unknown) => error instanceof HubCommandError
        && error.code === 'failed'
        && error.message === 'dsh-session-hub: failed',
    )
    assert.equal(adapter.getSnapshot().sessions.find(row => row.id === 's1')?.pinned, true)
  })
})

test('openSession delegates for eligible rows and rejects removed/archived targets', async () => {
  const host = readyHost()
  host.setOpenImpl(() => { throw new Error('host details') })
  await withAdapter(host, async adapter => {
    await flushMicrotasks()
    await assert.rejects(
      adapter.openSession('s1'),
      (error: unknown) => error instanceof HubCommandError && error.code === 'failed',
    )
    assert.deepEqual(host.calls.openSession, ['s1'])
    host.setOpenImpl(() => {})

    host.workspaceList.set(workspaceSnapshot({ archivedSessionIds: [sid('s2')] }))
    await flushMicrotasks()
    await assert.rejects(
      adapter.openSession('s2'),
      (error: unknown) => error instanceof HubCommandError && error.code === 'archived',
    )
    await assert.rejects(
      adapter.openSession('missing'),
      (error: unknown) => error instanceof HubCommandError && error.code === 'not-found',
    )
    assert.deepEqual(host.calls.openSession, ['s1'])
  })
})

test('workspace terminal error disables pinned only and blocks writes', async () => {
  const host = readyHost({ pinnedSessionIds: [sid('s2')] })
  host.workspaceList.set(workspaceSnapshot({
    state: 'error',
    phase: 'ready',
    error: { code: 'workspace/unavailable', message: 'down' } as never,
    pinnedSessionIds: [sid('s2')],
  }))
  await withAdapter(host, async adapter => {
    adapter.attachStatusSource(host.status)
    await flushMicrotasks()
    const view = selectHubView(adapter.getSnapshot(), DAY)
    assert.equal(view.pinnedAvailable, false)
    assert.deepEqual(view.pinned, [])
    assert.deepEqual(view.running.map(row => row.id), ['s1'])
    assert.equal(adapter.getSnapshot().writeBlocked, true)
    await assert.rejects(
      adapter.setPinned('s1', true),
      (error: unknown) => error instanceof HubCommandError && error.code === 'stale',
    )
  })
})

test('snapshot reference is stable when host updates do not change derived data', async () => {
  const host = readyHost()
  await withAdapter(host, async adapter => {
    adapter.attachStatusSource(host.status)
    await flushMicrotasks()
    const initial = adapter.getSnapshot()
    let notifications = 0
    const unsubscribe = adapter.subscribe(() => { notifications += 1 })

    host.sessionList.set(sessionList([
      summary('s1', { title: 'Alpha', running: true, updatedAt: 999, projectionValues: EMPTY_COMPLETION }),
      summary('s2', { title: 'Beta', updatedAt: 999, projectionValues: EMPTY_COMPLETION }),
    ]))
    await flushMicrotasks()
    assert.equal(adapter.getSnapshot(), initial)
    assert.equal(notifications, 0)

    host.sessionList.set(sessionList([
      summary('s1', { title: 'Alpha renamed', running: true, projectionValues: EMPTY_COMPLETION }),
      summary('s2', { title: 'Beta', projectionValues: EMPTY_COMPLETION }),
    ]))
    await flushMicrotasks()
    assert.notEqual(adapter.getSnapshot(), initial)
    assert.equal(notifications, 1)
    unsubscribe()
  })
})

test('dispose removes all source subscriptions and suppresses notifications', async () => {
  const host = readyHost()
  const adapter = createHostAdapter(host.deps)
  const detach = adapter.attachStatusSource(host.status)
  await flushMicrotasks()
  let notifications = 0
  adapter.subscribe(() => { notifications += 1 })
  adapter.dispose()
  detach()
  assert.equal(host.sessionList.listenerCount, 0)
  assert.equal(host.workspaceList.listenerCount, 0)
  assert.equal(host.connectionState.listenerCount, 0)
  assert.equal(host.connectionGeneration.listenerCount, 0)
  assert.equal(host.status.listenerCount, 0)
  host.sessionList.set(sessionList([summary('changed')]))
  await flushMicrotasks()
  assert.equal(notifications, 0)
})

test('completion projection maps null without refresh and remains available without status source', async () => {
  const host = createFakeHost()
  host.connect(1, '/home/a')
  host.sessionList.set(sessionList([
    summary('done', { projectionValues: { sessionHubCompletion: { completedAt: DAY.start + 100 } } }),
    summary('idle', { projectionValues: EMPTY_COMPLETION }),
  ]))
  host.workspaceList.set(workspaceSnapshot())
  await withAdapter(host, async (adapter) => {
    await flushMicrotasks()
    const snapshot = adapter.getSnapshot()
    assert.equal(snapshot.completedAvailable, true)
    assert.equal(snapshot.statusAvailable, false)
    assert.equal(snapshot.sessions.find(row => row.id === 'done')?.completedAt, DAY.start + 100)
    assert.equal(Object.hasOwn(snapshot.sessions.find(row => row.id === 'idle') ?? {}, 'completedAt'), false)
    const view = selectHubView(snapshot, DAY)
    assert.deepEqual(view.completed.map(row => row.id), ['done'])
    assert.deepEqual(host.calls.refreshProjections, [])
  })
})

test('known completions remain countable when unrelated old sessions lack the new projection', async () => {
  const host = createFakeHost()
  host.connect(1, '/home/a')
  host.sessionList.set(sessionList([
    summary('done', {
      updatedAt: 500,
      projectionValues: { sessionHubCompletion: { completedAt: DAY.start + 100 } },
    }),
    summary('legacy', { updatedAt: -1_000_000_000_000 }),
  ]))
  host.workspaceList.set(workspaceSnapshot())
  await withAdapter(host, async (adapter) => {
    await new Promise<void>(resolve => { setImmediate(resolve) })
    const snapshot = adapter.getSnapshot()
    assert.equal(snapshot.completedAvailable, true)
    assert.deepEqual(selectHubView(snapshot, DAY).completed.map(row => row.id), ['done'])
    assert.deepEqual(host.calls.refreshProjections, [])
  })
})

test('missing or malformed completion triggers one bounded refresh and becomes available after projection arrives', async () => {
  const host = createFakeHost()
  host.connect(1, '/home/a')
  host.sessionList.set(sessionList([summary('cold')]))
  host.workspaceList.set(workspaceSnapshot())
  let release!: () => void
  host.setRefreshProjectionsImpl(async (rawId) => {
    await new Promise<void>((resolve) => { release = resolve })
    host.sessionList.set(sessionList([
      summary(String(rawId), { projectionValues: { sessionHubCompletion: { completedAt: DAY.start + 321 } } }),
    ]))
  })
  await withAdapter(host, async (adapter) => {
    await new Promise<void>(resolve => { setImmediate(resolve) })
    assert.deepEqual(host.calls.refreshProjections, ['cold'])
    assert.equal(adapter.getSnapshot().completedAvailable, false)
    assert.deepEqual(selectHubView(adapter.getSnapshot(), DAY).completed, [])
    release()
    await new Promise<void>(resolve => { setImmediate(resolve) })
    assert.deepEqual(host.calls.refreshProjections, ['cold'])
    assert.equal(adapter.getSnapshot().completedAvailable, true)
    assert.deepEqual(selectHubView(adapter.getSnapshot(), DAY).completed.map(row => row.id), ['cold'])
  })

  const invalid = createFakeHost()
  invalid.connect(1, '/home/a')
  invalid.sessionList.set(sessionList([
    summary('bad', { projectionValues: { sessionHubCompletion: { completedAt: -1 } } }),
  ]))
  invalid.workspaceList.set(workspaceSnapshot())
  await withAdapter(invalid, async (adapter) => {
    await new Promise<void>(resolve => { setImmediate(resolve) })
    await new Promise<void>(resolve => { setImmediate(resolve) })
    assert.deepEqual(invalid.calls.refreshProjections, ['bad'])
    assert.equal(adapter.getSnapshot().completedAvailable, false)
  })
})

test('completed history overlaps running and pinned, updates in place, and follows archive eligibility', async () => {
  const firstAt = DAY.start + 100
  const secondAt = DAY.start + 200
  const newestAt = DAY.end - 1
  const host = createFakeHost()
  host.connect(1, '/home/a')
  const rows = (s1At: number, s1Title = 'First') => [
    summary('s1', {
      title: s1Title,
      running: true,
      projectionValues: { sessionHubCompletion: { completedAt: s1At } },
    }),
    summary('s2', { projectionValues: { sessionHubCompletion: { completedAt: secondAt } } }),
  ]
  host.sessionList.set(sessionList(rows(firstAt)))
  host.workspaceList.set(workspaceSnapshot({ pinnedSessionIds: [sid('s1')] }))
  host.status.set(new Map([
    [sid('s1'), statusRow('s1', { running: true })],
    [sid('s2'), statusRow('s2')],
  ]))
  await withAdapter(host, async (adapter) => {
    adapter.attachStatusSource(host.status)
    await flushMicrotasks()
    let view = selectHubView(adapter.getSnapshot(), DAY)
    assert.deepEqual(view.running.map(row => row.id), ['s1'])
    assert.deepEqual(view.completed.map(row => row.id), ['s2', 's1'])
    assert.deepEqual(view.pinned.map(row => row.id), ['s1'])
    assert.equal(adapter.getSnapshot().sessions.find(row => row.id === 's1')?.activity, 'active')

    const before = adapter.getSnapshot().sessions.find(row => row.id === 's2')
    host.sessionList.set(sessionList(rows(firstAt)))
    await flushMicrotasks()
    assert.equal(adapter.getSnapshot().sessions.find(row => row.id === 's2'), before)

    host.sessionList.set(sessionList(rows(newestAt, 'First renamed')))
    await flushMicrotasks()
    view = selectHubView(adapter.getSnapshot(), DAY)
    assert.deepEqual(view.completed.map(row => row.id), ['s1', 's2'])
    assert.equal(view.completed[0]?.completedAt, newestAt)
    assert.equal(view.completed[0]?.title, 'First renamed')

    host.workspaceList.set(workspaceSnapshot({ pinnedSessionIds: [sid('s1')], archivedSessionIds: [sid('s1')] }))
    await flushMicrotasks()
    view = selectHubView(adapter.getSnapshot(), DAY)
    assert.deepEqual(view.completed.map(row => row.id), ['s2'])
    assert.deepEqual(view.pinned, [])
    assert.deepEqual(view.running, [])
  })
})

test('completion refresh failures do not notify or retry within a generation, and a new generation retries', async () => {
  const host = createFakeHost()
  host.connect(1, '/home/a')
  host.sessionList.set(sessionList([summary('cold')]))
  host.workspaceList.set(workspaceSnapshot())
  host.setRefreshProjectionsImpl(() => Promise.reject(new Error('private')))
  await withAdapter(host, async (adapter) => {
    await new Promise<void>(resolve => { setImmediate(resolve) })
    let notifications = 0
    const unsubscribe = adapter.subscribe(() => { notifications += 1 })
    await new Promise<void>(resolve => { setImmediate(resolve) })
    assert.deepEqual(host.calls.refreshProjections, ['cold'])
    assert.equal(notifications, 0)
    assert.equal(adapter.getSnapshot().completedAvailable, false)
    assert.deepEqual(host.diagnostics, [])
    host.setRefreshImpl(() => Promise.resolve())
    host.connect(2, '/home/a')
    await new Promise<void>(resolve => { setImmediate(resolve) })
    assert.deepEqual(host.calls.refreshProjections, ['cold', 'cold'])
    unsubscribe()
  })
})
