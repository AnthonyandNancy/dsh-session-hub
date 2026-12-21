/** One flat, single-line Session row with status, title, and pin action. */

import { useCallback, type ReactNode } from 'react'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import {
  IconPinFillRegular,
  IconPinOutlineRegular,
  StateDot,
  Tooltip,
  type StateDotState,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { SessionId } from '@deepseek-ai/dsh-session'
import { NS } from '../locale.ts'
import type { HubSession } from '../model/types.ts'

type SessionHubTranslate = PropsLocale<typeof NS>['t']
type UseSessionAccess = PropsRuntime<'shell.overlay'>['useSessionAccess']

export interface SessionRowProps {
  readonly session: HubSession
  readonly selected: boolean
  readonly statusAvailable: boolean
  readonly completedView: boolean
  readonly pending: boolean
  readonly writeBlocked: boolean
  readonly t: SessionHubTranslate
  readonly useSessionAccess: UseSessionAccess
  readonly onOpen: (id: string) => void
  readonly onSetPinned: (id: string, desired: boolean) => void
  readonly registerRow: (id: string, element: HTMLLIElement | null) => void
}

function statusPresentation(
  session: HubSession,
  statusAvailable: boolean,
  completedView: boolean,
  t: SessionHubTranslate,
): { readonly state: StateDotState; readonly label: string } {
  if (completedView && session.completedAt !== undefined) {
    return {
      state: session.unread ? 'done' : 'idle',
      label: t('status.completed'),
    }
  }
  if (session.activity === 'waiting') {
    switch (session.pendingKind) {
      case 'approval':
        return { state: 'warning', label: t('status.waitingApproval') }
      case 'plan-review':
        return { state: 'warning', label: t('status.planReview') }
      case 'question':
        return { state: 'warning', label: t('status.waitingAnswer') }
      default:
        return { state: 'warning', label: t('status.waiting') }
    }
  }
  if (session.activity === 'active') {
    return { state: 'ongoing', label: t('status.running') }
  }
  if (session.completedAt !== undefined) {
    return {
      state: session.unread ? 'done' : 'idle',
      label: t('status.completed'),
    }
  }
  if (session.failed) {
    return { state: 'error', label: t('status.failed') }
  }
  if (session.unread) {
    return { state: 'done', label: t('status.unread') }
  }
  if (session.activity === 'unknown' && statusAvailable) {
    return { state: 'idle', label: t('status.syncing') }
  }
  if (session.activity === 'inactive') {
    return { state: 'idle', label: t('status.idle') }
  }
  return { state: 'idle', label: t('status.unavailable') }
}

export function SessionRow({
  session,
  selected,
  statusAvailable,
  completedView,
  pending,
  writeBlocked,
  t,
  useSessionAccess,
  onOpen,
  onSetPinned,
  registerRow,
}: SessionRowProps): ReactNode {
  const sessionId = session.id as SessionId
  const canPin = useSessionAccess(sessionId, 'workspace/pinSession')
  const canUnpin = useSessionAccess(sessionId, 'workspace/unpinSession')
  const pinAllowed = session.pinned ? canUnpin : canPin
  const pinLabel = session.pinned ? t('action.unpin') : t('action.pin')
  const displayTitle = session.title !== '' ? session.title : t('session.untitled')
  const status = statusPresentation(session, statusAvailable, completedView, t)
  const setRowRef = useCallback(
    (element: HTMLLIElement | null): void => { registerRow(session.id, element) },
    [registerRow, session.id],
  )

  return (
    <li
      ref={setRowRef}
      className={`dsh-session-hub-row${selected ? ' dsh-session-hub-rowSelected' : ''}`}
      data-session-id={session.id}
    >
      <Tooltip label={displayTitle} onlyWhenClipped delayMs={500} portal>
        <button
          type="button"
          className="dsh-session-hub-open"
          data-session-hub-primary=""
          aria-current={selected ? 'true' : undefined}
          onClick={() => { onOpen(session.id) }}
        >
          <span className="dsh-session-hub-status" aria-hidden="true">
            <StateDot state={status.state} />
          </span>
          <span className="dsh-session-hub-sr-only">{status.label}</span>
          <span className="dsh-session-hub-title">{displayTitle}</span>
        </button>
      </Tooltip>
      <span className="dsh-session-hub-pinSlot">
        {pinAllowed ? (
          <Tooltip label={pinLabel} side="bottom" align="end" delayMs={500} portal>
            <button
              type="button"
              className="dsh-session-hub-pin"
              aria-label={pinLabel}
              data-session-hub-pin=""
              disabled={pending || writeBlocked}
              onClick={(event) => {
                event.stopPropagation()
                onSetPinned(session.id, !session.pinned)
              }}
            >
              {session.pinned
                ? <IconPinFillRegular size={14} />
                : <IconPinOutlineRegular size={14} />}
            </button>
          </Tooltip>
        ) : session.pinned ? (
          <span
            className="dsh-session-hub-pinStatic"
            role="img"
            aria-label={t('action.pinned')}
          >
            <IconPinFillRegular size={14} />
          </span>
        ) : null}
      </span>
    </li>
  )
}
