/** Flat Session list with isolated wheel scrolling and post-removal focus recovery. */

import {
  useCallback,
  useLayoutEffect,
  useRef,
  type ReactNode,
} from 'react'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import { NS } from '../locale.ts'
import type { HubSession } from '../model/types.ts'
import { SessionRow } from './SessionRow.tsx'

export interface SessionListProps {
  readonly rows: readonly HubSession[]
  readonly selectedId: string | null
  readonly statusAvailable: boolean
  readonly completedView: boolean
  readonly writeBlocked: boolean
  readonly pendingPinIds: readonly string[]
  readonly fallbackFocusId: string
  readonly listLabel: string
  readonly t: PropsLocale<typeof NS>['t']
  readonly useSessionAccess: PropsRuntime<'shell.overlay'>['useSessionAccess']
  readonly onOpen: (id: string) => void
  readonly onSetPinned: (id: string, desired: boolean) => void
}

export function SessionList({
  rows,
  selectedId,
  statusAvailable,
  completedView,
  writeBlocked,
  pendingPinIds,
  fallbackFocusId,
  listLabel,
  t,
  useSessionAccess,
  onOpen,
  onSetPinned,
}: SessionListProps): ReactNode {
  const listRef = useRef<HTMLUListElement | null>(null)
  const rowRefs = useRef(new Map<string, HTMLLIElement>())
  const previousIdsRef = useRef<readonly string[]>([])
  const removedFocusRef = useRef<string | null>(null)
  const lastFocusedRowRef = useRef<string | null>(null)
  const lastPinRowRef = useRef<string | null>(null)
  const pendingPins = new Set(pendingPinIds)

  const registerRow = useCallback((id: string, element: HTMLLIElement | null): void => {
    const previous = rowRefs.current.get(id)
    if (element === null) {
      if (previous !== undefined && previous.contains(document.activeElement)) {
        removedFocusRef.current = id
      }
      rowRefs.current.delete(id)
      return
    }
    if (
      previous !== undefined
      && previous !== element
      && previous.contains(document.activeElement)
    ) {
      removedFocusRef.current = id
    }
    rowRefs.current.set(id, element)
  }, [])

  useLayoutEffect(() => {
    const element = listRef.current
    if (element === null) return
    const doc = element.ownerDocument
    const stopWheel = (event: WheelEvent): void => {
      event.stopPropagation()
    }
    const clearOutsidePointer = (event: PointerEvent): void => {
      const target = event.target as Node | null
      if (target === null || !element.contains(target)) {
        lastFocusedRowRef.current = null
        lastPinRowRef.current = null
      }
    }
    element.addEventListener('wheel', stopWheel, { passive: true })
    doc.addEventListener('pointerdown', clearOutsidePointer, true)
    return () => {
      element.removeEventListener('wheel', stopWheel)
      doc.removeEventListener('pointerdown', clearOutsidePointer, true)
    }
  }, [])

  useLayoutEffect(() => {
    const currentIds = rows.map(row => row.id)
    const previousIds = previousIdsRef.current
    previousIdsRef.current = currentIds
    let removedId = removedFocusRef.current
    removedFocusRef.current = null
    const list = listRef.current
    const doc = list?.ownerDocument ?? document
    if (removedId === null) {
      const active = doc.activeElement
      const activeInsideList = active !== null && list !== null && list.contains(active)
      const focusCanRecover = active === null
        || active === doc.body
        || active === doc.documentElement
        || activeInsideList
      for (const candidate of [lastPinRowRef.current, lastFocusedRowRef.current]) {
        if (
          focusCanRecover
          && candidate !== null
          && previousIds.includes(candidate)
          && !currentIds.includes(candidate)
        ) {
          removedId = candidate
          break
        }
      }
    }
    if (removedId === null) {
      if (
        lastPinRowRef.current !== null
        && (!currentIds.includes(lastPinRowRef.current) || !pendingPins.has(lastPinRowRef.current))
      ) {
        lastPinRowRef.current = null
      }
      return
    }
    if (currentIds.includes(removedId)) return
    if (lastFocusedRowRef.current === removedId) lastFocusedRowRef.current = null
    if (lastPinRowRef.current === removedId) lastPinRowRef.current = null

    const oldIndex = previousIds.indexOf(removedId)
    let targetId: string | undefined
    if (oldIndex >= 0) {
      if (oldIndex < currentIds.length) targetId = currentIds[oldIndex]
      else if (currentIds.length > 0) targetId = currentIds[currentIds.length - 1]
    } else if (currentIds.length > 0) {
      targetId = currentIds[0]
    }

    if (targetId !== undefined) {
      const targetRow = rowRefs.current.get(targetId)
      const targetButton = targetRow?.querySelector<HTMLButtonElement>('[data-session-hub-primary]')
      if (targetButton !== undefined && targetButton !== null) {
        lastFocusedRowRef.current = targetId
        targetButton.focus()
        return
      }
    }
    const fallback = doc.getElementById(fallbackFocusId)
    if (fallback instanceof HTMLElement) fallback.focus()
  }, [rows, fallbackFocusId])

  useLayoutEffect(() => {
    const doc = document
    return () => {
      const list = listRef.current
      const active = doc.activeElement
      const activeInside = list !== null && active !== null && list.contains(active)
      const activeIsBody = active === null || active === doc.body || active === doc.documentElement
      const tracked = removedFocusRef.current !== null
        || ((lastFocusedRowRef.current !== null || lastPinRowRef.current !== null) && activeIsBody)
      if (!activeInside && !tracked) return
      lastFocusedRowRef.current = null
      lastPinRowRef.current = null
      removedFocusRef.current = null
      const fallback = doc.getElementById(fallbackFocusId)
      if (fallback instanceof HTMLElement) fallback.focus()
    }
  }, [fallbackFocusId])

  return (
    <ul
      ref={listRef}
      className="dsh-session-hub-list"
      aria-label={listLabel}
      onFocus={(event) => {
        const target = event.target as Element
        const row = typeof target.closest === 'function' ? target.closest('[data-session-id]') : null
        const id = row?.getAttribute('data-session-id') ?? null
        if (id !== null) lastFocusedRowRef.current = id
      }}
      onClickCapture={(event) => {
        const target = event.target as Element
        const row = typeof target.closest === 'function' ? target.closest('[data-session-id]') : null
        const id = row?.getAttribute('data-session-id') ?? null
        if (id !== null) {
          lastFocusedRowRef.current = id
          const isPin = typeof target.closest === 'function'
            && target.closest('[data-session-hub-pin]') !== null
          lastPinRowRef.current = isPin ? id : null
        }
      }}
    >
      {rows.map(session => (
        <SessionRow
          key={session.id}
          session={session}
          selected={selectedId !== null && session.id === selectedId}
          statusAvailable={statusAvailable}
          completedView={completedView}
          pending={pendingPins.has(session.id)}
          writeBlocked={writeBlocked}
          t={t}
          useSessionAccess={useSessionAccess}
          onOpen={onOpen}
          onSetPinned={onSetPinned}
          registerRow={registerRow}
        />
      ))}
    </ul>
  )
}
