/** Shared client-visible completion projection contract. */
import type {} from '@deepseek-ai/dsh-session-projection/types'

export const SESSION_HUB_COMPLETION_KEY = 'sessionHubCompletion' as const

export interface SessionHubCompletion {
  readonly completedAt: number | null
}

declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionMap {
    /** Latest normally completed turn time; survives later runs and failed endings. */
    sessionHubCompletion: SessionHubCompletion
  }
}

export function isSessionHubCompletion(value: unknown): value is SessionHubCompletion {
  if (typeof value !== 'object' || value === null) return false
  const keys = Object.keys(value)
  if (keys.length !== 1 || keys[0] !== 'completedAt') return false
  const completedAt = (value as { completedAt?: unknown }).completedAt
  return completedAt === null
    || (typeof completedAt === 'number' && Number.isSafeInteger(completedAt) && completedAt >= 0)
}
