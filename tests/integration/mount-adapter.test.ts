import { test } from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { MountAdapter } from '../../src/adapters/mount-adapter.ts'
import type { DiagnosticCode } from '../../src/diagnostics.ts'

async function flush(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
}

function fixture(options: { outlets?: number; scrollports?: number; wrapOutlet?: boolean } = {}): {
  dom: JSDOM
  doc: Document
  sidebar: HTMLElement
  scrollport: HTMLElement
  region: HTMLElement
  outlets: HTMLElement[]
} {
  const scrollports = options.scrollports ?? 1
  const outlets = options.outlets ?? 1
  let scrollportHtml = ''
  for (let s = 0; s < scrollports; s += 1) {
    let outletHtml = ''
    for (let i = 0; i < outlets; i += 1) {
      outletHtml += '<div data-slot="sidebar.workspaces"><div data-sidebar-workspace-header=""></div></div>'
    }
    const regionContent = options.wrapOutlet === true
      ? `<div data-extra-wrapper="">${outletHtml}</div>`
      : outletHtml
    scrollportHtml += `<div data-sidebar-scrollport=""><nav data-more=""></nav><div class="region">${regionContent}</div></div>`
  }
  const dom = new JSDOM(
    `<!doctype html><html><body><div data-slot="sidebar">${scrollportHtml}</div></body></html>`,
    { pretendToBeVisual: true, url: 'https://test.local/' },
  )
  const doc = dom.window.document
  const sidebar = doc.querySelector<HTMLElement>('[data-slot="sidebar"]')
  const scrollport = doc.querySelector<HTMLElement>('[data-sidebar-scrollport]')
  const region = scrollport?.parentElement?.querySelector<HTMLElement>('.region') ?? null
  assert.ok(sidebar)
  assert.ok(scrollport)
  assert.ok(region)
  return {
    dom,
    doc,
    sidebar,
    scrollport,
    region,
    outlets: [...doc.querySelectorAll<HTMLElement>('[data-slot="sidebar.workspaces"]')],
  }
}

test('mounts one display-contents host immediately before the workspace outlet', async () => {
  const { doc, region, outlets } = fixture()
  const outlet = outlets[0]
  assert.ok(outlet)
  const targets: Array<HTMLElement | null> = []
  const diagnostics: DiagnosticCode[] = []
  const adapter = new MountAdapter({
    doc,
    onTargetChange: target => { targets.push(target) },
    onDiagnostic: code => { diagnostics.push(code) },
  })
  adapter.start()
  await flush()

  const host = doc.querySelector<HTMLElement>('[data-dsh-session-hub-host]')
  assert.ok(host)
  assert.equal(host.parentElement, region)
  assert.equal(host.nextElementSibling, outlet)
  assert.equal(host.style.display, 'contents')
  assert.equal(doc.querySelectorAll('[data-dsh-session-hub-host]').length, 1)
  assert.equal(targets.length, 1)
  assert.equal(targets[0], host)
  assert.deepEqual(diagnostics, [])
  adapter.dispose()
})

test('reports missing, ambiguous, and invalid anchors once per episode without mounting', async () => {
  const missing = fixture({ outlets: 0 })
  const missingDiagnostics: DiagnosticCode[] = []
  const missingAdapter = new MountAdapter({
    doc: missing.doc,
    onTargetChange: () => {},
    onDiagnostic: code => { missingDiagnostics.push(code) },
  })
  missingAdapter.start()
  await flush()
  missing.dom.window.dispatchEvent(new missing.dom.window.Event('resize'))
  missing.scrollport.append(missing.doc.createElement('div'))
  await flush()
  assert.deepEqual(missingDiagnostics, ['ANCHOR_MISSING'])
  assert.equal(missing.doc.querySelector('[data-dsh-session-hub-host]'), null)
  missingAdapter.dispose()

  const ambiguous = fixture({ outlets: 2 })
  const ambiguousDiagnostics: DiagnosticCode[] = []
  const ambiguousAdapter = new MountAdapter({
    doc: ambiguous.doc,
    onTargetChange: () => {},
    onDiagnostic: code => { ambiguousDiagnostics.push(code) },
  })
  ambiguousAdapter.start()
  await flush()
  assert.deepEqual(ambiguousDiagnostics, ['ANCHOR_AMBIGUOUS'])
  assert.equal(ambiguous.doc.querySelector('[data-dsh-session-hub-host]'), null)
  ambiguousAdapter.dispose()

  const invalid = fixture({ wrapOutlet: true })
  const invalidDiagnostics: DiagnosticCode[] = []
  const invalidAdapter = new MountAdapter({
    doc: invalid.doc,
    onTargetChange: () => {},
    onDiagnostic: code => { invalidDiagnostics.push(code) },
  })
  invalidAdapter.start()
  await flush()
  assert.deepEqual(invalidDiagnostics, ['ANCHOR_LAYOUT_INVALID'])
  assert.equal(invalid.doc.querySelector('[data-dsh-session-hub-host]'), null)
  invalidAdapter.dispose()
})

test('collapsing removes the target without a diagnostic and expanding restores it', async () => {
  const { doc, scrollport } = fixture()
  const targets: Array<HTMLElement | null> = []
  const diagnostics: DiagnosticCode[] = []
  const adapter = new MountAdapter({
    doc,
    onTargetChange: target => { targets.push(target) },
    onDiagnostic: code => { diagnostics.push(code) },
  })
  adapter.start()
  await flush()
  assert.equal(doc.querySelectorAll('[data-dsh-session-hub-host]').length, 1)

  scrollport.removeAttribute('data-sidebar-scrollport')
  await flush()
  assert.equal(doc.querySelectorAll('[data-dsh-session-hub-host]').length, 0)
  assert.deepEqual(diagnostics, [])
  assert.equal(targets.at(-1), null)

  scrollport.setAttribute('data-sidebar-scrollport', '')
  await flush()
  assert.equal(doc.querySelectorAll('[data-dsh-session-hub-host]').length, 1)
  assert.ok(targets.at(-1) instanceof doc.defaultView!.HTMLElement)
  assert.deepEqual(diagnostics, [])
  adapter.dispose()
})

test('anchor replacement reuses exactly one host and recovers after full sidebar rebuild', async () => {
  const { doc, region, outlets } = fixture()
  const targets: Array<HTMLElement | null> = []
  const diagnostics: DiagnosticCode[] = []
  let slotListener: (() => void) | undefined
  let unsubscribed = 0
  const adapter = new MountAdapter({
    doc,
    onTargetChange: target => { targets.push(target) },
    onDiagnostic: code => { diagnostics.push(code) },
    subscribeSlotChanges: listener => {
      slotListener = listener
      return () => { unsubscribed += 1 }
    },
  })
  adapter.start()
  await flush()
  const firstOutlet = outlets[0]
  assert.ok(firstOutlet)

  const replacement = doc.createElement('div')
  replacement.setAttribute('data-slot', 'sidebar.workspaces')
  firstOutlet.replaceWith(replacement)
  await flush()
  assert.equal(doc.querySelectorAll('[data-dsh-session-hub-host]').length, 1)
  const host = doc.querySelector<HTMLElement>('[data-dsh-session-hub-host]')
  assert.ok(host)
  assert.equal(host.nextElementSibling, replacement)
  assert.equal(region.querySelectorAll('[data-dsh-session-hub-host]').length, 1)

  const newSidebar = doc.createElement('div')
  newSidebar.setAttribute('data-slot', 'sidebar')
  newSidebar.innerHTML = '<div data-sidebar-scrollport=""><div class="region"><div data-slot="sidebar.workspaces"></div></div></div>'
  doc.querySelector('[data-slot="sidebar"]')?.replaceWith(newSidebar)
  slotListener?.()
  await flush()
  assert.equal(doc.querySelectorAll('[data-dsh-session-hub-host]').length, 1)
  const rebuiltHost = doc.querySelector<HTMLElement>('[data-dsh-session-hub-host]')
  assert.ok(rebuiltHost)
  assert.equal(rebuiltHost.nextElementSibling, newSidebar.querySelector('[data-slot="sidebar.workspaces"]'))
  assert.deepEqual(diagnostics, [])
  adapter.dispose()
  assert.equal(unsubscribed, 1)
})

test('dispose removes host/listeners and repeated start-dispose leaves no residue', async () => {
  const { doc, scrollport } = fixture()
  let finalTarget: HTMLElement | null | undefined
  let unsubscribed = 0
  for (let i = 0; i < 30; i += 1) {
    const adapter = new MountAdapter({
      doc,
      onTargetChange: target => { finalTarget = target },
      onDiagnostic: () => {},
      subscribeSlotChanges: () => () => { unsubscribed += 1 },
    })
    adapter.start()
    await flush()
    assert.equal(doc.querySelectorAll('[data-dsh-session-hub-host]').length, 1)
    adapter.dispose()
    assert.equal(doc.querySelectorAll('[data-dsh-session-hub-host]').length, 0)
  }
  assert.equal(unsubscribed, 30)
  assert.equal(finalTarget, null)

  scrollport.append(doc.createElement('div'))
  await flush()
  assert.equal(doc.querySelectorAll('[data-dsh-session-hub-host]').length, 0)
})
