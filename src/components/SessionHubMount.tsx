/** Root-scoped overlay mount entry that portals the Session Hub into the sidebar host node. */

import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import type { HubHostAdapter } from '../adapters/host-adapter.ts'
import { MountAdapter } from '../adapters/mount-adapter.ts'
import type { DiagnosticReporter } from '../diagnostics.ts'
import { NS } from '../locale.ts'
import type { PreferenceStore } from '../preferences.ts'
import { installStyles } from '../styles.ts'
import { SessionHubPanel } from './SessionHubPanel.tsx'

export interface SessionHubInjected {
  readonly adapter: HubHostAdapter
  readonly preferences: PreferenceStore
  readonly subscribeSidebarChanges: (listener: () => void) => () => void
  readonly diagnostics: DiagnosticReporter
}

export type SessionHubMountProps = PropsRuntime<'shell.overlay'>
  & PropsLocale<typeof NS>
  & InjectFace<SessionHubInjected>

export function SessionHubMount(props: SessionHubMountProps): ReactNode {
  const [host, setHost] = useState<HTMLElement | null>(null)
  const {
    adapter,
    preferences,
    subscribeSidebarChanges,
    diagnostics,
    usePanelInfo,
    useSessionAccess,
    t,
  } = props

  useEffect(() => {
    if (typeof document === 'undefined') return
    let active = true
    const removeStyles = installStyles(document)
    const mount = new MountAdapter({
      doc: document,
      onTargetChange: target => { if (active) setHost(target) },
      onDiagnostic: code => { diagnostics.report(code) },
      onDiagnosticRecovered: code => { diagnostics.reset(code) },
      subscribeSlotChanges: subscribeSidebarChanges,
    })
    mount.start()
    return () => {
      active = false
      mount.dispose()
      removeStyles()
    }
  }, [diagnostics, subscribeSidebarChanges])

  if (host === null) return null
  return createPortal(
    <SessionHubPanel
      adapter={adapter}
      preferences={preferences}
      usePanelInfo={usePanelInfo}
      useSessionAccess={useSessionAccess}
      t={t}
    />,
    host,
  )
}
