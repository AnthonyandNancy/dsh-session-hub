import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  PREFERENCES_STORAGE_KEY,
  createPreferenceStore,
} from '../../src/preferences.ts'

function memoryStorage(initial?: string): {
  storage: { getItem(key: string): string | null; setItem(key: string, value: string): void }
  value: () => string | null
  writes: () => number
} {
  let stored: string | null = initial ?? null
  let writes = 0
  return {
    storage: {
      getItem(key) {
        assert.equal(key, PREFERENCES_STORAGE_KEY)
        return stored
      },
      setItem(key, value) {
        assert.equal(key, PREFERENCES_STORAGE_KEY)
        stored = value
        writes += 1
      },
    },
    value: () => stored,
    writes: () => writes,
  }
}

test('defaults to running and round-trips only the minimal preference object', () => {
  const fake = memoryStorage()
  const store = createPreferenceStore({ storage: fake.storage, origin: 'https://localhost:1234' })
  assert.deepEqual(store.getSnapshot(), { schemaVersion: 1, activeTab: 'running' })

  let notifications = 0
  const unsubscribe = store.subscribe(() => { notifications += 1 })
  store.setActiveTab('pinned')
  assert.deepEqual(store.getSnapshot(), { schemaVersion: 1, activeTab: 'pinned' })
  assert.equal(notifications, 1)
  assert.equal(fake.writes(), 1)
  assert.deepEqual(JSON.parse(fake.value() ?? 'null'), { schemaVersion: 1, activeTab: 'pinned' })

  store.setActiveTab('pinned')
  assert.equal(notifications, 1)
  assert.equal(fake.writes(), 1)
  unsubscribe()
})

test('accepts and round-trips the completed tab while keeping the minimal stored shape', () => {
  const fake = memoryStorage()
  const store = createPreferenceStore({ storage: fake.storage, origin: 'https://localhost:1234' })
  store.setActiveTab('completed')
  assert.deepEqual(store.getSnapshot(), { schemaVersion: 1, activeTab: 'completed' })
  assert.deepEqual(JSON.parse(fake.value() ?? 'null'), { schemaVersion: 1, activeTab: 'completed' })
  const restored = createPreferenceStore({ storage: fake.storage, origin: 'https://localhost:1234' })
  assert.deepEqual(restored.getSnapshot(), { schemaVersion: 1, activeTab: 'completed' })
})

test('restores a valid stored preference', () => {
  const fake = memoryStorage(JSON.stringify({ schemaVersion: 1, activeTab: 'pinned' }))
  const store = createPreferenceStore({ storage: fake.storage, origin: 'https://localhost:1234' })
  assert.deepEqual(store.getSnapshot(), { schemaVersion: 1, activeTab: 'pinned' })
})

test('invalid JSON, schema, or enum falls back to running without throwing', () => {
  const invalidValues = [
    '{',
    'null',
    '[]',
    '{}',
    JSON.stringify({ schemaVersion: 2, activeTab: 'pinned' }),
    JSON.stringify({ schemaVersion: 1, activeTab: 'other' }),
    JSON.stringify({ schemaVersion: 1, activeTab: 'pinned', extra: true }),
  ]
  for (const raw of invalidValues) {
    const fake = memoryStorage(raw)
    const store = createPreferenceStore({ storage: fake.storage, origin: 'https://localhost:1234' })
    assert.deepEqual(store.getSnapshot(), { schemaVersion: 1, activeTab: 'running' }, raw)
  }
})

test('storage failures never break the store or block in-memory updates', () => {
  const throwingGet = {
    getItem() { throw new Error('denied') },
    setItem() { throw new Error('quota') },
  }
  const store = createPreferenceStore({ storage: throwingGet, origin: 'https://localhost:1234' })
  assert.deepEqual(store.getSnapshot(), { schemaVersion: 1, activeTab: 'running' })
  store.setActiveTab('pinned')
  assert.deepEqual(store.getSnapshot(), { schemaVersion: 1, activeTab: 'pinned' })
})

test('unusable origin or missing storage stays memory-only', () => {
  let touched = false
  const storage = {
    getItem() { touched = true; return null },
    setItem() { touched = true },
  }
  for (const origin of [undefined, null, '', 'null']) {
    const store = createPreferenceStore({ storage, origin })
    store.setActiveTab('pinned')
    assert.deepEqual(store.getSnapshot(), { schemaVersion: 1, activeTab: 'pinned' })
  }
  assert.equal(touched, false)

  const noStorage = createPreferenceStore({ storage: null, origin: 'https://localhost:1234' })
  noStorage.setActiveTab('pinned')
  assert.deepEqual(noStorage.getSnapshot(), { schemaVersion: 1, activeTab: 'pinned' })
})

test('notifies subscribers and isolates listener failures', () => {
  const fake = memoryStorage()
  const store = createPreferenceStore({ storage: fake.storage, origin: 'https://localhost:1234' })
  let second = 0
  store.subscribe(() => { throw new Error('listener') })
  store.subscribe(() => { second += 1 })
  store.setActiveTab('pinned')
  assert.equal(second, 1)
})
