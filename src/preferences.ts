/** Minimal namespaced UI preference store: only the active Tab is persisted. */

import type { HostObservable } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { TabKey } from './model/types.ts'

export interface PreferenceState {
  readonly schemaVersion: 1
  readonly activeTab: TabKey
}

export interface PreferenceStore extends HostObservable<PreferenceState> {
  setActiveTab(tab: TabKey): void
}

export interface PreferenceEnvironment {
  readonly storage?: Pick<Storage, 'getItem' | 'setItem'> | null | undefined
  readonly origin?: string | null | undefined
}

export const PREFERENCES_STORAGE_KEY = 'dsh.session-hub.preferences.v1'

const DEFAULT_PREFERENCES: PreferenceState = Object.freeze({
  schemaVersion: 1,
  activeTab: 'running',
})

function isPreferenceState(value: unknown): value is PreferenceState {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  if (Object.keys(record).length !== 2) return false
  if (record.schemaVersion !== 1) return false
  return record.activeTab === 'running' || record.activeTab === 'completed' || record.activeTab === 'pinned'
}

function resolveEnvironment(env: PreferenceEnvironment | undefined): {
  storage: Pick<Storage, 'getItem' | 'setItem'> | undefined
  origin: string | undefined
} {
  if (env !== undefined) {
    return {
      storage: env.storage ?? undefined,
      origin: env.origin ?? undefined,
    }
  }

  let storage: Pick<Storage, 'getItem' | 'setItem'> | undefined
  try {
    if (typeof globalThis.localStorage !== 'undefined') storage = globalThis.localStorage
  } catch {
    storage = undefined
  }
  const origin = typeof globalThis.location === 'object' && globalThis.location !== null
    ? globalThis.location.origin
    : undefined
  return { storage, origin }
}

/**
 * Create the UI preference store.
 * localStorage is already scoped by browser origin/local user; an opaque or missing
 * origin, or unavailable storage, degrades to in-memory state.
 */
export function createPreferenceStore(env?: PreferenceEnvironment): PreferenceStore {
  const { storage, origin } = resolveEnvironment(env)
  const usableOrigin = origin !== undefined && origin !== '' && origin !== 'null'
  const canPersist = usableOrigin && storage !== undefined

  let state: PreferenceState = DEFAULT_PREFERENCES
  const listeners = new Set<() => void>()

  if (canPersist) {
    try {
      const raw = storage.getItem(PREFERENCES_STORAGE_KEY)
      if (raw !== null) {
        const parsed: unknown = JSON.parse(raw)
        if (isPreferenceState(parsed)) {
          state = { schemaVersion: 1, activeTab: parsed.activeTab }
        }
      }
    } catch {
      state = DEFAULT_PREFERENCES
    }
  }

  function notify(): void {
    for (const listener of Array.from(listeners)) {
      try {
        listener()
      } catch {
        // Listener failures are isolated from other subscribers and storage writes.
      }
    }
  }

  return {
    getSnapshot(): PreferenceState {
      return state
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    setActiveTab(tab: TabKey): void {
      if (tab !== 'running' && tab !== 'completed' && tab !== 'pinned') return
      if (state.activeTab === tab) return
      state = { schemaVersion: 1, activeTab: tab }
      if (canPersist) {
        try {
          storage.setItem(
            PREFERENCES_STORAGE_KEY,
            JSON.stringify({ schemaVersion: 1, activeTab: tab }),
          )
        } catch {
          // Keep the in-memory update when persistence is unavailable.
        }
      }
      notify()
    },
  }
}
