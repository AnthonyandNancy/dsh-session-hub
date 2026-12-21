/** Prefix-scoped stylesheet lifecycle; no global reset or host class overrides. */

export const STYLESHEET_ATTR = 'data-dsh-session-hub-style'

export const STYLESHEET_TEXT = `
.dsh-session-hub-panel {
  --dsh-session-hub-row-height: 32px;
  --dsh-session-hub-tabs-height: 30px;
  display: flex;
  flex-direction: column;
  flex: none;
  min-width: 0;
  min-height: 0;
  max-height: 166px;
  max-height: max(var(--dsh-session-hub-tabs-height), 35cqh);
  box-sizing: border-box;
  padding: 0 var(--dsh-sidebar-inline-padding, 8px) 8px;
  color: var(--dsw-alias-label-primary);
  font-size: 14px;
  line-height: 20px;
  overflow: hidden;
}
.dsh-session-hub-tabs {
  display: flex;
  align-items: center;
  gap: 2px;
  flex: none;
  height: var(--dsh-session-hub-tabs-height);
  min-width: 0;
}
.dsh-session-hub-tab {
  appearance: none;
  border: 0;
  border-radius: var(--dsw-radius-sm, 6px);
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font: inherit;
  font-size: 13px;
  line-height: 20px;
  height: 26px;
  padding: 0 8px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  max-width: 50%;
  cursor: pointer;
  white-space: nowrap;
}
.dsh-session-hub-tab[aria-selected='true'] {
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-interactive-bg-hover);
  font-weight: 500;
}
@media (hover: hover) {
  .dsh-session-hub-tab:hover {
    background: var(--dsw-alias-interactive-bg-hover);
  }
}
.dsh-session-hub-tab:focus-visible,
.dsh-session-hub-open:focus-visible,
.dsh-session-hub-pin:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, Highlight);
  outline-offset: -2px;
}
.dsh-session-hub-tabLabel {
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}
.dsh-session-hub-tabCount {
  flex: none;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  color: var(--dsw-alias-label-tertiary);
}
.dsh-session-hub-tabpanel {
  display: flex;
  flex-direction: column;
  flex: 0 1 auto;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}
.dsh-session-hub-tabpanel[hidden] {
  display: none;
}
.dsh-session-hub-list {
  list-style: none;
  margin: 0;
  padding: 0;
  flex: 0 1 auto;
  min-height: 0;
  max-height: calc(4 * var(--dsh-session-hub-row-height));
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
}
.dsh-session-hub-row {
  display: flex;
  align-items: center;
  gap: 0;
  height: var(--dsh-session-hub-row-height);
  min-width: 0;
  box-sizing: border-box;
  padding: 0 4px 0 calc(var(--dsh-sidebar-row-padding, 12px) - var(--dsh-sidebar-paint-inset, 3px));
  border-inline: var(--dsh-sidebar-paint-inset, 3px) solid transparent;
  border-radius: var(--dsw-radius-md, 8px);
  background-clip: padding-box;
  color: var(--dsw-alias-label-primary);
}
.dsh-session-hub-rowSelected,
.dsh-session-hub-row:focus-within {
  background-color: var(--dsw-alias-interactive-bg-hover);
}
@media (hover: hover) {
  .dsh-session-hub-row:hover {
    background-color: var(--dsw-alias-interactive-bg-hover);
  }
}
.dsh-session-hub-open {
  flex: 1 1 auto;
  min-width: 0;
  height: 100%;
  display: flex;
  align-items: center;
  padding: 0;
  border: 0;
  border-radius: inherit;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.dsh-session-hub-status {
  flex: none;
  width: 16px;
  height: 20px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--dsw-alias-label-tertiary);
}
.dsh-session-hub-title {
  flex: 1 1 auto;
  min-width: 0;
  margin: 0 8px 0 var(--dsh-sidebar-label-gap, 6px);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsh-session-hub-pinSlot {
  flex: none;
  width: 24px;
  height: 24px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.dsh-session-hub-pin {
  width: 24px;
  height: 24px;
  padding: 0;
  border: 0;
  border-radius: var(--dsw-radius-sm, 6px);
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}
@media (hover: hover) {
  .dsh-session-hub-pin:hover {
    background: var(--dsw-alias-interactive-bg-hover);
    color: var(--dsw-alias-label-primary);
  }
  .dsh-session-hub-row .dsh-session-hub-pin {
    opacity: 0;
    transition: opacity 120ms ease;
  }
  .dsh-session-hub-row:hover .dsh-session-hub-pin,
  .dsh-session-hub-row:focus-within .dsh-session-hub-pin {
    opacity: 1;
  }
}
.dsh-session-hub-pin:disabled {
  opacity: 0.45;
  cursor: default;
}
.dsh-session-hub-pinStatic {
  width: 24px;
  height: 24px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--dsw-alias-label-tertiary);
}
.dsh-session-hub-banner {
  flex: none;
  padding: 4px 4px 2px;
  font-size: 12px;
  line-height: 16px;
  color: var(--dsw-alias-label-secondary);
  overflow-wrap: anywhere;
}
.dsh-session-hub-bannerError {
  color: var(--dsw-alias-label-error, var(--dsw-alias-label-secondary));
}
.dsh-session-hub-state {
  flex: none;
  padding: 8px 4px;
  color: var(--dsw-alias-label-tertiary);
  font-size: 12px;
  line-height: 16px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsh-session-hub-sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
@media (prefers-reduced-motion: reduce) {
  .dsh-session-hub-pin {
    transition: none !important;
  }
}
`

interface StyleEntry {
  readonly element: HTMLStyleElement
  count: number
}

const styleEntries = new WeakMap<Document, StyleEntry>()

/**
 * Install the one plugin stylesheet for a document with ref-counted cleanup.
 */
export function installStyles(doc: Document): () => void {
  let entry = styleEntries.get(doc)
  if (entry === undefined) {
    const existing = doc.querySelector<HTMLStyleElement>(`style[${STYLESHEET_ATTR}]`)
    let element: HTMLStyleElement
    if (existing !== null) {
      element = existing
      element.textContent = STYLESHEET_TEXT
    } else {
      element = doc.createElement('style')
      element.setAttribute(STYLESHEET_ATTR, '')
      element.textContent = STYLESHEET_TEXT
      ;(doc.head ?? doc.documentElement).append(element)
    }
    entry = { element, count: 0 }
    styleEntries.set(doc, entry)
  }
  entry.count += 1
  let released = false
  return () => {
    if (released) return
    released = true
    const current = styleEntries.get(doc)
    if (current === undefined || current !== entry) return
    current.count -= 1
    if (current.count <= 0) {
      styleEntries.delete(doc)
      current.element.remove()
    }
  }
}
