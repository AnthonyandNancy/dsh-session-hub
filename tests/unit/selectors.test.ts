import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { HubSession, HubSnapshot } from '../../src/model/types.ts'
import {
  selectEligible,
  selectHubView,
  selectPinned,
  selectRunning,
} from '../../src/model/selectors.ts'

function session(overrides: Partial<HubSession> & Pick<HubSession, 'id'>): HubSession {
  return {
    id: overrides.id,
    title: overrides.title ?? overrides.id,
    activity: overrides.activity ?? 'inactive',
    pinned: overrides.pinned ?? false,
    archived: overrides.archived ?? false,
    accessible: overrides.accessible ?? true,
    navigable: overrides.navigable ?? true,
    internal: overrides.internal ?? false,
    unread: overrides.unread ?? false,
    failed: overrides.failed ?? false,
    ...(overrides.pendingKind === undefined ? {} : { pendingKind: overrides.pendingKind }),
    ...(overrides.activityObservedAt === undefined ? {} : { activityObservedAt: overrides.activityObservedAt }),
  }
}

test('selectEligible keeps only accessible, navigable, non-internal, non-archived sessions', () => {
  const sessions = [
    session({ id: 'ok' }),
    session({ id: 'archived', archived: true }),
    session({ id: 'inaccessible', accessible: false }),
    session({ id: 'not-navigable', navigable: false }),
    session({ id: 'internal', internal: true }),
  ]
  assert.deepEqual(selectEligible(sessions).map(item => item.id), ['ok'])
})

test('selectRunning includes active and waiting sessions, sorts timed desc then untimed by id', () => {
  const eligible = selectEligible([
    session({ id: 'baseline-b', activity: 'active' }),
    session({ id: 'newer', activity: 'active', activityObservedAt: 200 }),
    session({ id: 'baseline-a', activity: 'active' }),
    session({ id: 'older', activity: 'active', activityObservedAt: 100 }),
    session({ id: 'waiting', activity: 'waiting', pendingKind: 'approval', activityObservedAt: 300 }),
    session({ id: 'idle', activity: 'inactive' }),
    session({ id: 'unknown', activity: 'unknown' }),
  ])
  assert.deepEqual(selectRunning(eligible).map(item => item.id), [
    'waiting',
    'newer',
    'older',
    'baseline-a',
    'baseline-b',
  ])
})

test('selectRunning ties observedAt by stable id and ignores title differences', () => {
  const eligible = selectEligible([
    session({ id: 'b', title: 'Alpha', activity: 'active', activityObservedAt: 100 }),
    session({ id: 'a', title: 'Zulu', activity: 'active', activityObservedAt: 100 }),
  ])
  assert.deepEqual(selectRunning(eligible).map(item => item.id), ['a', 'b'])
})

test('selectPinned follows native global pin order and removes ineligible, duplicate, unresolved ids', () => {
  const sessions = [
    session({ id: 'p1', pinned: true }),
    session({ id: 'p2', pinned: true, archived: true }),
    session({ id: 'p3', pinned: true }),
    session({ id: 'not-pinned', pinned: false }),
  ]
  const eligible = selectEligible(sessions)
  assert.deepEqual(
    selectPinned(eligible, ['p3', 'missing', 'p2', 'p1', 'p3']).map(item => item.id),
    ['p3', 'p1'],
  )
})

test('selectPinned falls back to deterministic title and id order without nativePinOrder', () => {
  const eligible = selectEligible([
    session({ id: 'b', title: 'Beta', pinned: true }),
    session({ id: 'a2', title: 'Alpha', pinned: true }),
    session({ id: 'a1', title: 'Alpha', pinned: true }),
    session({ id: 'none', title: 'Aardvark', pinned: false }),
  ])
  assert.deepEqual(selectPinned(eligible, undefined).map(item => item.id), ['a1', 'a2', 'b'])
})

test('selectHubView keeps tabs independent with overlap and unique ids per tab', () => {
  const shared = session({ id: 'shared', activity: 'active', pinned: true, activityObservedAt: 10 })
  const duplicate = { ...shared }
  const snapshot: HubSnapshot = {
    generation: 'g1',
    readiness: 'ready',
    sessions: [shared, duplicate, session({ id: 'pinned-only', pinned: true })],
    nativePinOrder: ['pinned-only', 'shared'],
    activeSessionId: 'shared',
    statusAvailable: true,
    pinnedAvailable: true,
    writeBlocked: false,
    pendingPinIds: [],
  }
  const view = selectHubView(snapshot)
  assert.deepEqual(view.running.map(item => item.id), ['shared'])
  assert.deepEqual(view.pinned.map(item => item.id), ['pinned-only', 'shared'])
  assert.equal(view.runningAvailable, true)
  assert.equal(view.pinnedAvailable, true)
  assert.equal(view.activeSessionId, 'shared')
})

test('selectHubView reports unavailable dependencies without fabricating rows', () => {
  const snapshot: HubSnapshot = {
    generation: 'g1',
    readiness: 'stale',
    sessions: [session({ id: 'active', activity: 'active', pinned: true })],
    nativePinOrder: ['active'],
    activeSessionId: null,
    statusAvailable: false,
    pinnedAvailable: false,
    writeBlocked: true,
    pendingPinIds: [],
  }
  const view = selectHubView(snapshot)
  assert.deepEqual(view.running, [])
  assert.deepEqual(view.pinned, [])
  assert.equal(view.runningAvailable, false)
  assert.equal(view.pinnedAvailable, false)
})

test('session models have no workspace, project, path, or cwd fields', () => {
  const value = session({ id: 'x' })
  const forbidden = ['workspaceId', 'workspaceLabel', 'workspacePath', 'projectName', 'projectId', 'cwd', 'workspaceGroups']
  for (const key of forbidden) {
    assert.equal(Object.hasOwn(value, key), false, key)
  }
})
