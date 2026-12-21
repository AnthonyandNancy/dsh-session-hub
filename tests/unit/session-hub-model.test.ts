import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildHubSnapshot } from '../../src/model/session-hub-model.ts'

const base = {
  generation: 'g1',
  readiness: 'ready' as const,
  pinnedSessionIds: [],
  archivedSessionIds: [],
  activeSessionId: null,
  statusAvailable: true,
  pinnedAvailable: true,
  completedAvailable: true,
  writeBlocked: false,
}

test('buildHubSnapshot produces flat session rows without cwd, displayTitle, or workspace fields', () => {
  const snapshot = buildHubSnapshot({
    ...base,
    sessions: [
      {
        id: 's1',
        title: '  Hello  ',
        origin: 'user',
        blank: false,
        statusRunning: true,
        pendingInteraction: undefined,
        unread: false,
        failed: false,
      },
      {
        id: 'untitled',
        title: '   ',
        origin: 'user',
        blank: false,
        statusRunning: false,
      },
    ],
    pinnedSessionIds: ['s1'],
    nativePinOrder: ['s1'],
    observedAtBySession: new Map([['s1', 50]]),
  })

  assert.equal(snapshot.sessions.length, 2)
  const first = snapshot.sessions[0]
  assert.ok(first)
  assert.equal(first.title, 'Hello')
  assert.equal(first.activity, 'active')
  assert.equal(first.pinned, true)
  assert.equal(first.activityObservedAt, 50)
  const second = snapshot.sessions[1]
  assert.ok(second)
  assert.equal(second.title, '')
  assert.equal(second.activity, 'inactive')
  for (const forbidden of ['workspaceId', 'workspaceLabel', 'workspacePath', 'projectName', 'projectId', 'cwd', 'displayTitle', 'workspaceGroups']) {
    assert.equal(Object.hasOwn(first, forbidden), false, forbidden)
  }
})

test('buildHubSnapshot marks subagent/side/blank as non-navigable and archived as excluded', () => {
  const snapshot = buildHubSnapshot({
    ...base,
    sessions: [
      { id: 'sub', origin: 'subagent', blank: false },
      { id: 'side', origin: 'side', blank: false },
      { id: 'blank', origin: 'user', blank: true },
      { id: 'archived', origin: 'user', blank: false },
      { id: 'migration', origin: 'user', blank: false },
    ],
    pinnedSessionIds: ['archived', 'migration'],
    archivedSessionIds: ['archived'],
  })
  const byId = new Map(snapshot.sessions.map(item => [item.id, item]))
  assert.equal(byId.get('sub')?.internal, true)
  assert.equal(byId.get('sub')?.navigable, false)
  assert.equal(byId.get('side')?.navigable, false)
  assert.equal(byId.get('blank')?.navigable, false)
  assert.equal(byId.get('archived')?.archived, true)
  assert.equal(byId.get('archived')?.pinned, false)
  assert.equal(byId.get('migration')?.navigable, true)
  assert.equal(byId.get('migration')?.pinned, true)
})

test('buildHubSnapshot clears status-derived flags when status source is unavailable', () => {
  const snapshot = buildHubSnapshot({
    ...base,
    statusAvailable: false,
    sessions: [{
      id: 's', origin: 'user', blank: false, statusRunning: true,
      pendingInteraction: { kind: 'approval' }, unread: true, failed: true,
    }],
  })
  const row = snapshot.sessions[0]
  assert.ok(row)
  assert.equal(row.activity, 'unknown')
  assert.equal(row.unread, false)
  assert.equal(row.failed, false)
  assert.equal(snapshot.statusAvailable, false)
})

test('buildHubSnapshot deduplicates session and pending pin ids', () => {
  const snapshot = buildHubSnapshot({
    ...base,
    sessions: [
      { id: 's', origin: 'user', blank: false },
      { id: 's', origin: 'user', blank: false, title: 'duplicate' },
    ],
    pendingPinIds: ['s', 's', 'other'],
  })
  assert.equal(snapshot.sessions.length, 1)
  assert.deepEqual(snapshot.pendingPinIds, ['s', 'other'])
})


test('buildHubSnapshot keeps only numeric completion times and preserves them without status', () => {
  const snapshot = buildHubSnapshot({
    ...base,
    statusAvailable: false,
    completedAvailable: true,
    sessions: [
      { id: 'done', origin: 'user', blank: false, completion: { completedAt: 500 } },
      { id: 'empty', origin: 'user', blank: false, completion: { completedAt: null } },
      { id: 'missing', origin: 'user', blank: false },
    ],
  })
  assert.equal(snapshot.sessions[0]?.completedAt, 500)
  assert.equal(snapshot.sessions[0]?.activity, 'unknown')
  assert.equal(Object.hasOwn(snapshot.sessions[1] ?? {}, 'completedAt'), false)
  assert.equal(Object.hasOwn(snapshot.sessions[2] ?? {}, 'completedAt'), false)
  assert.equal(snapshot.completedAvailable, true)
})
