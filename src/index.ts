/** Host entry: register the incremental completion projection on the plugin fiber. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-session-projection'
import { sessionHubCompletionProjection } from './host/completion-projection.ts'

export const inject = ['sessionProjections']

export async function apply(ctx: Context): Promise<void> {
  await ctx.sessionProjections.register(sessionHubCompletionProjection)
}
