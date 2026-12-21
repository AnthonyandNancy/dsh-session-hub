/** Three-tab, flat Session Hub panel. */

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import { HubCommandError, type HubHostAdapter } from '../adapters/host-adapter.ts'
import { NS } from '../locale.ts'
import { localDayRange, type LocalDayRange } from '../model/local-day.ts'
import { selectHubView } from '../model/selectors.ts'
import type { TabKey } from '../model/types.ts'
import type { PreferenceStore } from '../preferences.ts'
import { PanelState } from './PanelState.tsx'
import { SessionList } from './SessionList.tsx'
import { SessionTabs, TAB_ORDER } from './SessionTabs.tsx'

type SessionHubTranslate = PropsLocale<typeof NS>['t']

export interface SessionHubPanelProps {
  readonly adapter: HubHostAdapter
  readonly preferences: PreferenceStore
  readonly usePanelInfo: PropsRuntime<'shell.overlay'>['usePanelInfo']
  readonly useSessionAccess: PropsRuntime<'shell.overlay'>['useSessionAccess']
  readonly t: SessionHubTranslate
}

type CommandError = 'open' | 'pin' | 'unpin'

const ERROR_KEYS: Record<CommandError, 'error.openFailed' | 'error.pinFailed' | 'error.unpinFailed'> = {
  open: 'error.openFailed',
  pin: 'error.pinFailed',
  unpin: 'error.unpinFailed',
}

const MAX_TIMER_DELAY = 2_147_483_647

function useLocalDay(): LocalDayRange {
  const [day, setDay] = useState<LocalDayRange>(() => localDayRange(Date.now()))

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const sync = (): void => {
      if (timer !== undefined) clearTimeout(timer)
      const now = Date.now()
      const next = localDayRange(now)
      setDay(previous => (
        previous.start === next.start && previous.end === next.end ? previous : next
      ))
      const delay = Math.min(Math.max(0, next.end - now), MAX_TIMER_DELAY)
      timer = setTimeout(sync, delay)
    }
    const onVisibility = (): void => {
      if (document.visibilityState === 'visible') sync()
    }
    sync()
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('focus', sync)
    return () => {
      if (timer !== undefined) clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('focus', sync)
    }
  }, [])

  return day
}

export function SessionHubPanel({
  adapter,
  preferences,
  usePanelInfo,
  useSessionAccess,
  t,
}: SessionHubPanelProps): ReactNode {
  const snapshot = useSyncExternalStore(adapter.subscribe, adapter.getSnapshot)
  const preference = useSyncExternalStore(preferences.subscribe, preferences.getSnapshot)
  const day = useLocalDay()
  const view = useMemo(() => selectHubView(snapshot, day), [snapshot, day])
  const conversationVisible = usePanelInfo(info => info.activePanelId === null)
  const [commandError, setCommandError] = useState<CommandError | null>(null)
  const mountedRef = useRef(true)
  const idPrefix = useId()
  const activeTab: TabKey = preference.activeTab
  const tabId = (tab: TabKey): string => `${idPrefix}-tab-${tab}`
  const panelId = (tab: TabKey): string => `${idPrefix}-panel-${tab}`
  const countsUnknown = snapshot.readiness === 'loading' || snapshot.readiness === 'error'

  const runningCount = !view.runningAvailable
    ? null
    : (view.running.length === 0 && countsUnknown ? null : view.running.length)
  const completedCount = !view.completedAvailable
    ? null
    : (view.completed.length === 0 && countsUnknown ? null : view.completed.length)
  const pinnedCount = !view.pinnedAvailable
    ? null
    : (view.pinned.length === 0 && countsUnknown ? null : view.pinned.length)

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  const openSession = (id: string): void => {
    void adapter.openSession(id).then(
      () => { if (mountedRef.current) setCommandError(null) },
      () => { if (mountedRef.current) setCommandError('open') },
    )
  }

  const setPinned = (id: string, desired: boolean): void => {
    void adapter.setPinned(id, desired).then(
      () => { if (mountedRef.current) setCommandError(null) },
      (error: unknown) => {
        if (error instanceof HubCommandError && (error.code === 'pending' || error.code === 'stale')) {
          return
        }
        if (mountedRef.current) setCommandError(desired ? 'pin' : 'unpin')
      },
    )
  }

  const renderContent = (tab: TabKey): ReactNode => {
    const rows = tab === 'running'
      ? view.running
      : tab === 'completed' ? view.completed : view.pinned
    if (snapshot.readiness === 'loading' && rows.length === 0) {
      return <PanelState kind="loading" text={t('state.loading')} />
    }

    if (tab === 'running') {
      if (!view.runningAvailable) {
        return <PanelState kind="unavailable" text={t('state.runningUnavailable')} />
      }
      if (view.running.length > 0) {
        return (
          <SessionList
            rows={view.running}
            selectedId={conversationVisible ? view.activeSessionId : null}
            statusAvailable={snapshot.statusAvailable}
            completedView={false}
            writeBlocked={snapshot.writeBlocked}
            pendingPinIds={snapshot.pendingPinIds}
            fallbackFocusId={tabId('running')}
            listLabel={t('list.running.aria')}
            t={t}
            useSessionAccess={useSessionAccess}
            onOpen={openSession}
            onSetPinned={setPinned}
          />
        )
      }
      if (snapshot.readiness === 'error') {
        return <PanelState kind="error" text={t('state.error')} />
      }
      return <PanelState kind="empty" text={t('empty.running')} />
    }

    if (tab === 'completed') {
      if (!view.completedAvailable) {
        return <PanelState kind="unavailable" text={t('state.completedUnavailable')} />
      }
      if (view.completed.length > 0) {
        return (
          <SessionList
            rows={view.completed}
            selectedId={conversationVisible ? view.activeSessionId : null}
            statusAvailable={snapshot.statusAvailable}
            completedView
            writeBlocked={snapshot.writeBlocked}
            pendingPinIds={snapshot.pendingPinIds}
            fallbackFocusId={tabId('completed')}
            listLabel={t('list.completed.aria')}
            t={t}
            useSessionAccess={useSessionAccess}
            onOpen={openSession}
            onSetPinned={setPinned}
          />
        )
      }
      if (snapshot.readiness === 'error') {
        return <PanelState kind="error" text={t('state.error')} />
      }
      return <PanelState kind="empty" text={t('empty.completed')} />
    }

    if (!view.pinnedAvailable) {
      return <PanelState kind="unavailable" text={t('state.pinnedUnavailable')} />
    }
    if (view.pinned.length > 0) {
      return (
        <SessionList
          rows={view.pinned}
          selectedId={conversationVisible ? view.activeSessionId : null}
          statusAvailable={snapshot.statusAvailable}
          completedView={false}
          writeBlocked={snapshot.writeBlocked}
          pendingPinIds={snapshot.pendingPinIds}
          fallbackFocusId={tabId('pinned')}
          listLabel={t('list.pinned.aria')}
          t={t}
          useSessionAccess={useSessionAccess}
          onOpen={openSession}
          onSetPinned={setPinned}
        />
      )
    }
    if (snapshot.readiness === 'error') {
      return <PanelState kind="error" text={t('state.error')} />
    }
    return <PanelState kind="empty" text={t('empty.pinned')} />
  }

  return (
    <div className="dsh-session-hub-panel" role="region" aria-label={t('panel.aria')}>
      <SessionTabs
        activeTab={activeTab}
        runningCount={runningCount}
        completedCount={completedCount}
        pinnedCount={pinnedCount}
        idPrefix={idPrefix}
        onSelect={(tab) => { preferences.setActiveTab(tab) }}
        t={t}
      />
      {snapshot.readiness === 'stale' ? (
        <div className="dsh-session-hub-banner" role="status">{t('state.stale')}</div>
      ) : null}
      {commandError !== null ? (
        <div className="dsh-session-hub-banner dsh-session-hub-bannerError" role="alert">
          {t(ERROR_KEYS[commandError])}
        </div>
      ) : null}
      {TAB_ORDER.map(tab => (
        <div
          key={tab}
          id={panelId(tab)}
          role="tabpanel"
          aria-labelledby={tabId(tab)}
          hidden={activeTab !== tab}
          className="dsh-session-hub-tabpanel"
        >
          {activeTab === tab ? renderContent(tab) : null}
        </div>
      ))}
    </div>
  )
}
