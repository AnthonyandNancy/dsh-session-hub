/** Lightweight empty/loading/unavailable/error row inside the panel. */

import type { ReactNode } from 'react'

export interface PanelStateProps {
  readonly kind: 'loading' | 'unavailable' | 'empty' | 'error'
  readonly text: string
}

export function PanelState({ kind, text }: PanelStateProps): ReactNode {
  return (
    <div
      className={`dsh-session-hub-state dsh-session-hub-state-${kind}`}
      role={kind === 'error' ? 'alert' : 'status'}
    >
      {text}
    </div>
  )
}
