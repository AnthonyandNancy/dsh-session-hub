/** Tablist for the Running and Pinned session views. */

import { useRef, type KeyboardEvent, type ReactNode } from 'react'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import { NS } from '../locale.ts'
import type { TabKey } from '../model/types.ts'

export interface SessionTabsProps {
  readonly activeTab: TabKey
  readonly runningCount: number | null
  readonly pinnedCount: number | null
  readonly idPrefix: string
  readonly onSelect: (tab: TabKey) => void
  readonly t: PropsLocale<typeof NS>['t']
}

const TAB_ORDER: readonly TabKey[] = ['running', 'pinned']

export function SessionTabs({
  activeTab,
  runningCount,
  pinnedCount,
  idPrefix,
  onSelect,
  t,
}: SessionTabsProps): ReactNode {
  const buttons = useRef<Record<TabKey, HTMLButtonElement | null>>({
    running: null,
    pinned: null,
  })

  const select = (tab: TabKey): void => {
    onSelect(tab)
    buttons.current[tab]?.focus()
  }

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, tab: TabKey): void => {
    let next: TabKey | undefined
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowLeft':
        next = tab === 'running' ? 'pinned' : 'running'
        break
      case 'Home':
        next = 'running'
        break
      case 'End':
        next = 'pinned'
        break
      default:
        return
    }
    event.preventDefault()
    event.stopPropagation()
    if (next !== undefined) select(next)
  }

  return (
    <div className="dsh-session-hub-tabs" role="tablist" aria-label={t('tablist.aria')}>
      {TAB_ORDER.map((tab) => {
        const label = t(tab === 'running' ? 'tab.running' : 'tab.pinned')
        const count = tab === 'running' ? runningCount : pinnedCount
        const countText = count === null ? '—' : String(count)
        return (
          <button
            key={tab}
            ref={(element) => { buttons.current[tab] = element }}
            id={`${idPrefix}-tab-${tab}`}
            type="button"
            role="tab"
            aria-selected={activeTab === tab}
            aria-controls={`${idPrefix}-panel-${tab}`}
            aria-label={count === null ? label : `${label} ${count}`}
            tabIndex={activeTab === tab ? 0 : -1}
            className="dsh-session-hub-tab"
            onClick={() => { onSelect(tab) }}
            onKeyDown={(event) => { onKeyDown(event, tab) }}
          >
            <span className="dsh-session-hub-tabLabel">{label}</span>
            <span className="dsh-session-hub-tabCount" aria-hidden="true">{countText}</span>
          </button>
        )
      })}
    </div>
  )
}
