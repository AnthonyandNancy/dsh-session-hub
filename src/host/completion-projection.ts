/** Host-owned incremental projection for a session's latest successful completion. */
import { z } from 'zod'
import type { ProjectionDefinition } from '@deepseek-ai/dsh-session-projection'
import {
  SESSION_HUB_COMPLETION_KEY,
  type SessionHubCompletion,
} from '../completion-contract.ts'

const completionSchema = z.object({
  completedAt: z.number().int().nonnegative().nullable(),
}).strict()

const EMPTY: SessionHubCompletion = Object.freeze({ completedAt: null })

export const sessionHubCompletionProjection = {
  key: SESSION_HUB_COMPLETION_KEY,
  stateSchema: completionSchema,
  stateVersion: 1,
  init: () => EMPTY,
  apply: (state, event) => {
    if (event.type !== 'turn/end' || event.data.reason.kind !== 'completed') return state
    return state.completedAt === event.time ? state : { completedAt: event.time }
  },
  wire: { viewSchema: completionSchema, view: state => state },
} satisfies ProjectionDefinition<typeof SESSION_HUB_COMPLETION_KEY, SessionHubCompletion>
