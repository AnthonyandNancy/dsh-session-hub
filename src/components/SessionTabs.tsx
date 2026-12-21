/** Tablist for the Running, Completed, and Pinned session views. */

import { useRef, type KeyboardEvent, type ReactNode } from 'react'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import { NS } from '../locale.ts'
import type { TabKey } from '../model/types.ts'

export interface SessionTabsProps {
  readonly activeTab: TabKey
  readonly runningCount: number | null
  readonly completedCount: number | null
  readonly pinnedCount: number | null
  readonly idPrefix: string
  readonly onSelect: (tab: TabKey) => void
  readonly t: PropsLocale<typeof NS>['t']
}

export const TAB_ORDER: readonly TabKey[] = ['running', 'completed', 'pinned']

const TAB_LABEL: Record<TabKey, 'tab.running' | 'tab.completed' | 'tab.pinned'> = {
  running: 'tab.running',
  completed: 'tab.completed',
  pinned: 'tab.pinned',
}

export function SessionTabs({
  activeTab,
  runningCount,
  completedCount,
  pinnedCount,
  idPrefix,
  onSelect,
  t,
}: SessionTabsProps): ReactNode {
  const buttons = useRef<Record<TabKey, HTMLButtonElement | null>>({
    running: null,
    completed: null,
    pinned: null,
  })

  const select = (tab: TabKey): void => {
    onSelect(tab)
    buttons.current[tab]?.focus()
  }

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, tab: TabKey): void => {
    let next: TabKey | undefined
    const index = TAB_ORDER.indexOf(tab)
    switch (event.key) {
      case 'ArrowRight':
        next = TAB_ORDER[(index + 1) % TAB_ORDER.length]
        break
      case 'ArrowLeft':
        next = TAB_ORDER[(index - 1 + TAB_ORDER.length) % TAB_ORDER.length]
        break
      case 'Home':
        next = TAB_ORDER[0]
        break
      case 'End':
        next = TAB_ORDER[TAB_ORDER.length - 1]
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
        const label = t(TAB_LABEL[tab])
        const count = tab === 'running'
          ? runningCount
          : tab === 'completed' ? completedCount : pinnedCount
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
