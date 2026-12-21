/** DOM mount adapter: find the sidebar outlet and attach one namespaced host node. */

import type { DiagnosticCode } from '../diagnostics.ts'

export interface MountAdapterOptions {
  readonly doc: Document
  readonly onTargetChange: (host: HTMLElement | null) => void
  readonly onDiagnostic: (code: DiagnosticCode) => void
  readonly onDiagnosticRecovered?: ((code: DiagnosticCode) => void) | undefined
  readonly subscribeSlotChanges?: ((listener: () => void) => () => void) | undefined
}

/**
 * Owns the DOM lifecycle for the Session Hub portal host. It never shadows the
 * native `sidebar.workspaces` slot and never mutates host-owned nodes.
 */
export class MountAdapter {
  private readonly doc: Document
  private readonly options: MountAdapterOptions
  private started = false
  private disposed = false
  private scheduled = false
  private host: HTMLDivElement | undefined
  private announcedTarget: HTMLElement | null = null
  private observer: MutationObserver | undefined
  private observedRoot: Node | undefined
  private unsubscribeSlots: (() => void) | undefined
  private activeDiagnostic: DiagnosticCode | undefined

  constructor(options: MountAdapterOptions) {
    this.options = options
    this.doc = options.doc
  }

  start(): void {
    if (this.started || this.disposed) return
    this.started = true
    this.unsubscribeSlots = this.options.subscribeSlotChanges?.(() => { this.scheduleReconcile() })
    this.doc.defaultView?.addEventListener('resize', this.handleResize)
    this.reconcileNow()
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.unsubscribeSlots?.()
    this.unsubscribeSlots = undefined
    this.doc.defaultView?.removeEventListener('resize', this.handleResize)
    this.disconnectObserver()
    this.host?.remove()
    if (this.announcedTarget !== null) {
      this.announcedTarget = null
      this.options.onTargetChange(null)
    }
  }

  private readonly handleResize = (): void => {
    this.scheduleReconcile()
  }

  private scheduleReconcile(): void {
    if (this.disposed || !this.started || this.scheduled) return
    this.scheduled = true
    queueMicrotask(() => {
      this.scheduled = false
      if (!this.disposed) this.reconcileNow()
    })
  }

  private reconcileNow(): void {
    if (this.disposed || !this.started) return

    const sidebarRoot = this.doc.querySelector<HTMLElement>('[data-slot="sidebar"]')
    this.ensureObserver(sidebarRoot)

    const scrollports = sidebarRoot !== null
      ? [...sidebarRoot.querySelectorAll<HTMLElement>('[data-sidebar-scrollport]')]
      : [...this.doc.querySelectorAll<HTMLElement>('[data-sidebar-scrollport]')]
    if (scrollports.length === 0) {
      this.clearDiagnostic()
      this.detachTarget()
      return
    }
    if (scrollports.length > 1) {
      this.detachTarget()
      this.report('ANCHOR_AMBIGUOUS')
      return
    }

    const scrollport = scrollports[0]
    if (scrollport === undefined) return
    const outlets = [...scrollport.querySelectorAll<HTMLElement>('[data-slot="sidebar.workspaces"]')]
    if (outlets.length === 0) {
      this.detachTarget()
      this.report('ANCHOR_MISSING')
      return
    }
    if (outlets.length > 1) {
      this.detachTarget()
      this.report('ANCHOR_AMBIGUOUS')
      return
    }

    const outlet = outlets[0]
    if (outlet === undefined) return
    const parent = outlet.parentElement
    if (
      sidebarRoot === null
      || outlet.closest('[data-slot="sidebar"]') !== sidebarRoot
      || parent === null
      || parent.parentElement !== scrollport
    ) {
      this.detachTarget()
      this.report('ANCHOR_LAYOUT_INVALID')
      return
    }

    this.clearDiagnostic()
    this.attachBefore(parent, outlet)
  }

  private attachBefore(parent: HTMLElement, outlet: HTMLElement): void {
    if (this.host === undefined) {
      const host = this.doc.createElement('div')
      host.setAttribute('data-dsh-session-hub-host', '')
      host.style.display = 'contents'
      this.host = host
    }
    const host = this.host
    if (host.parentElement !== parent || host.nextSibling !== outlet) {
      parent.insertBefore(host, outlet)
    }
    if (this.announcedTarget !== host) {
      this.announcedTarget = host
      this.options.onTargetChange(host)
    }
  }

  private detachTarget(): void {
    this.host?.remove()
    if (this.announcedTarget !== null) {
      this.announcedTarget = null
      this.options.onTargetChange(null)
    }
  }

  private report(code: DiagnosticCode): void {
    if (this.activeDiagnostic === code) return
    if (this.activeDiagnostic !== undefined) {
      this.options.onDiagnosticRecovered?.(this.activeDiagnostic)
    }
    this.activeDiagnostic = code
    this.options.onDiagnostic(code)
  }

  private clearDiagnostic(): void {
    if (this.activeDiagnostic === undefined) return
    const previous = this.activeDiagnostic
    this.activeDiagnostic = undefined
    this.options.onDiagnosticRecovered?.(previous)
  }

  private ensureObserver(root: HTMLElement | null): void {
    if (root === null) {
      this.disconnectObserver()
      return
    }
    if (this.observedRoot === root && this.observer !== undefined) return

    this.disconnectObserver()
    const Observer = this.doc.defaultView?.MutationObserver ?? globalThis.MutationObserver
    if (typeof Observer !== 'function') return
    const observer = new Observer(records => {
      if (records.some(record => this.isRelevantRecord(record))) this.scheduleReconcile()
    })
    observer.observe(root, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-sidebar-scrollport', 'data-slot'],
    })
    this.observer = observer
    this.observedRoot = root
  }

  private disconnectObserver(): void {
    this.observer?.disconnect()
    this.observer = undefined
    this.observedRoot = undefined
  }

  private isRelevantRecord(record: MutationRecord): boolean {
    if (record.type === 'attributes') return record.target !== this.host
    if (record.type !== 'childList' || record.target === this.host) return false
    const nodes = [...record.addedNodes, ...record.removedNodes]
    if (nodes.length === 0) return false
    return !nodes.every(node => node === this.host)
  }
}
