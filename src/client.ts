/** Client entry for the Session Hub plugin. */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-session-controller/client'
import type {} from '@deepseek-ai/dsh-api-workspace-controller/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import type { UiSessionStatus } from '@deepseek-ai/dsh-client-ui-session-status/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import { createHostAdapter, hostAdapterDepsFromContext } from './adapters/host-adapter.ts'
import { SessionHubMount } from './components/SessionHubMount.tsx'
import { createDiagnosticReporter } from './diagnostics.ts'
import { en, NS, zh } from './locale.ts'
import { createPreferenceStore } from './preferences.ts'

export const inject = [
  'slots',
  'sessions',
  'workspaces',
  'uiWorkspace',
  'uiSession',
  'layout',
  'connection',
  'locale',
]

export function apply(ctx: Context): void {
  const diagnostics = createDiagnosticReporter()
  const adapter = createHostAdapter(hostAdapterDepsFromContext(ctx, diagnostics))
  const preferences = createPreferenceStore()

  ctx.effect(() => () => { adapter.dispose() }, 'dsh-session-hub: host adapter')
  ctx.effect(() => {
    const disposeZh = ctx.locale.register(NS, 'zh', { ...zh })
    const disposeEn = ctx.locale.register(NS, 'en', { ...en })
    return () => {
      disposeEn()
      disposeZh()
    }
  }, 'dsh-session-hub: dictionaries')

  ctx.inject(['uiSession.sessionStatus'], (scope) => {
    const status = scope.get('uiSession.sessionStatus') as UiSessionStatus
    scope.effect(
      () => adapter.attachStatusSource(status),
      'dsh-session-hub: optional session status source',
    )
  })

  const subscribeSidebarChanges = (listener: () => void): (() => void) => {
    const offSidebar = ctx.slots.subscribe('sidebar', listener)
    const offWorkspaces = ctx.slots.subscribe('sidebar.workspaces', listener)
    return () => {
      offSidebar()
      offWorkspaces()
    }
  }

  ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay',
    id: 'dsh-session-hub',
    locale: NS,
    inject: () => ({
      adapter,
      preferences,
      subscribeSidebarChanges,
      diagnostics,
    }),
  }, SessionHubMount))
}
