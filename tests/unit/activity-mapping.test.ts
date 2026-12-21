import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { HubSession } from '../../src/model/types.ts'
import {
  advanceActivityObservation,
  createActivityObservation,
  mapActivity,
  sortRunningSessions,
} from '../../src/model/activity-mapping.ts'

test('mapActivity follows status priority and unknown semantics', () => {
  assert.deepEqual(
    mapActivity({ statusAvailable: false, statusRunning: true, pendingInteraction: { kind: 'approval' } }),
    { activity: 'unknown' },
  )
  assert.deepEqual(
    mapActivity({ statusAvailable: true, statusRunning: false, pendingInteraction: { kind: 'question' } }),
    { activity: 'waiting', pendingKind: 'question' },
  )
  assert.deepEqual(
    mapActivity({ statusAvailable: true, statusRunning: true, pendingInteraction: undefined }),
    { activity: 'active' },
  )
  assert.deepEqual(
    mapActivity({ statusAvailable: true, statusRunning: false, pendingInteraction: undefined }),
    { activity: 'inactive' },
  )
  assert.deepEqual(
    mapActivity({ statusAvailable: true, statusRunning: undefined, pendingInteraction: undefined }),
    { activity: 'unknown' },
  )
})

test('baseline running sessions stay untimed; later entries are observed once', () => {
  const created = createActivityObservation('g1')
  const baseline = advanceActivityObservation(created, {
    generation: 'g1',
    runningIds: ['baseline'],
    baselineReady: true,
    now: 1000,
  })
  assert.equal(baseline.baselineSettled, true)
  assert.equal(baseline.observedAt.has('baseline'), false)

  const transition = advanceActivityObservation(baseline, {
    generation: 'g1',
    runningIds: ['baseline', 'new-a'],
    baselineReady: true,
    now: 2000,
  })
  assert.equal(transition.observedAt.get('new-a'), 2000)
  assert.equal(transition.observedAt.has('baseline'), false)

  const stable = advanceActivityObservation(transition, {
    generation: 'g1',
    runningIds: ['baseline', 'new-a'],
    baselineReady: true,
    now: 5000,
  })
  assert.equal(stable.observedAt.get('new-a'), 2000)
  assert.equal(stable.observedAt.has('baseline'), false)
})

test('leaving running clears observation and re-entering gets a new timestamp', () => {
  const baseline = advanceActivityObservation(createActivityObservation('g1'), {
    generation: 'g1',
    runningIds: [],
    baselineReady: true,
    now: 100,
  })
  const first = advanceActivityObservation(baseline, {
    generation: 'g1',
    runningIds: ['a'],
    baselineReady: true,
    now: 200,
  })
  const stopped = advanceActivityObservation(first, {
    generation: 'g1',
    runningIds: [],
    baselineReady: true,
    now: 300,
  })
  assert.equal(stopped.observedAt.has('a'), false)
  const restarted = advanceActivityObservation(stopped, {
    generation: 'g1',
    runningIds: ['a'],
    baselineReady: true,
    now: 400,
  })
  assert.equal(restarted.observedAt.get('a'), 400)
})

test('a new generation resets baseline and observation state', () => {
  const baseline = advanceActivityObservation(createActivityObservation('g1'), {
    generation: 'g1',
    runningIds: ['baseline'],
    baselineReady: true,
    now: 100,
  })
  const first = advanceActivityObservation(baseline, {
    generation: 'g1',
    runningIds: ['baseline', 'new'],
    baselineReady: true,
    now: 200,
  })
  assert.equal(first.observedAt.get('new'), 200)

  const reset = advanceActivityObservation(first, {
    generation: 'g2',
    runningIds: ['new'],
    baselineReady: false,
    now: 300,
  })
  assert.equal(reset.generation, 'g2')
  assert.equal(reset.baselineSettled, false)
  assert.equal(reset.observedAt.size, 0)

  const nextBaseline = advanceActivityObservation(reset, {
    generation: 'g2',
    runningIds: ['new'],
    baselineReady: true,
    now: 400,
  })
  assert.equal(nextBaseline.observedAt.has('new'), false)
})

test('sortRunningSessions puts timed sessions first, newest first, then stable id', () => {
  const rows: HubSession[] = [
    { id: 'b', title: 'b', activity: 'active', pinned: false, archived: false, accessible: true, navigable: true, internal: false, unread: false, failed: false },
    { id: 'a', title: 'a', activity: 'active', activityObservedAt: 100, pinned: false, archived: false, accessible: true, navigable: true, internal: false, unread: false, failed: false },
    { id: 'c', title: 'c', activity: 'waiting', activityObservedAt: 200, pinned: false, archived: false, accessible: true, navigable: true, internal: false, unread: false, failed: false },
  ]
  assert.deepEqual(sortRunningSessions(rows).map(item => item.id), ['c', 'a', 'b'])
})
