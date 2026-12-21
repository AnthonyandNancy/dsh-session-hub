import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import { sessionHubCompletionProjection as projection } from '../../src/host/completion-projection.ts'

function turnStart(time: number): SessionEvent {
  return { type: 'turn/start', seq: 1, time, data: { turn: 1 } } as unknown as SessionEvent
}

function turnEnd(time: number, kind: string): SessionEvent {
  return {
    type: 'turn/end', seq: 2, time, data: { turn: 1, reason: { kind } },
  } as unknown as SessionEvent
}

function unrelated(time: number): SessionEvent {
  return { type: 'assistant/message', seq: 3, time, data: {} } as unknown as SessionEvent
}

test('completion projection starts empty and ignores unrelated events by reference', () => {
  const empty = projection.init()
  assert.deepEqual(empty, { completedAt: null })
  const next = projection.apply(empty, unrelated(100))
  assert.equal(next, empty)
  assert.deepEqual(projection.wire.view(next), { completedAt: null })
})

test('only a normally completed turn records its event time', () => {
  const empty = projection.init()
  const started = projection.apply(empty, turnStart(100))
  assert.equal(started, empty)
  const completed = projection.apply(started, turnEnd(200, 'completed'))
  assert.deepEqual(completed, { completedAt: 200 })
  assert.deepEqual(projection.wire.view(completed), { completedAt: 200 })
  assert.equal(projection.apply(completed, turnEnd(200, 'completed')), completed)
})

test('later normal completions update the time and non-success boundaries preserve the fact', () => {
  const empty = projection.init()
  const first = projection.apply(empty, turnEnd(200, 'completed'))
  const newer = projection.apply(first, turnEnd(300, 'completed'))
  assert.deepEqual(newer, { completedAt: 300 })
  assert.equal(projection.apply(newer, turnStart(400)), newer)
  assert.equal(projection.apply(newer, turnEnd(500, 'error')), newer)
  for (const kind of ['aborted', 'blocked', 'max-tokens', 'interrupted', 'forked']) {
    const accepted = projection.apply(empty, turnEnd(500, kind))
    assert.equal(accepted, empty, kind)
    assert.equal(projection.apply(first, turnEnd(500, kind)), first, kind)
  }
})

test('persisted schema accepts only the exact nullable non-negative integer shape', () => {
  for (const value of [{ completedAt: null }, { completedAt: 0 }, { completedAt: 1_700_000_000_000 }]) {
    assert.deepEqual(projection.stateSchema.parse(value), value)
  }
  for (const value of [null, {}, { completedAt: -1 }, { completedAt: 1.5 }, { completedAt: '1' }, { completedAt: null, extra: true }]) {
    assert.equal(projection.stateSchema.safeParse(value).success, false, JSON.stringify(value))
  }
})
