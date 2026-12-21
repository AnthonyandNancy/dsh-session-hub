import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { JSDOM } from 'jsdom'
import { createHostAdapter, HubCommandError } from '../../src/adapters/host-adapter.ts'
import { MountAdapter } from '../../src/adapters/mount-adapter.ts'
import {
  createDiagnosticReporter,
  DIAGNOSTIC_PREFIX,
  type DiagnosticCode,
} from '../../src/diagnostics.ts'
import { installStyles, STYLESHEET_ATTR, STYLESHEET_TEXT } from '../../src/styles.ts'
import {
  createFakeHost,
  flushMicrotasks,
  sessionList,
  sid,
  statusRow,
  summary,
  workspaceSnapshot,
} from '../helpers/fake-host.ts'

async function flush(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
}

function sourceFiles(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry)
    if (statSync(path).isDirectory()) out.push(...sourceFiles(path))
    else if (/\.(ts|tsx)$/.test(entry)) out.push(path)
  }
  return out
}

test('diagnostic reporter deduplicates active codes and resets per episode', () => {
  const lines: string[] = []
  const reporter = createDiagnosticReporter(line => { lines.push(line) })
  reporter.report('PIN_FAILED')
  reporter.report('PIN_FAILED')
  assert.deepEqual(lines, [`${DIAGNOSTIC_PREFIX} PIN_FAILED`])
  assert.equal(reporter.isActive('PIN_FAILED'), true)
  reporter.reset('PIN_FAILED')
  assert.equal(reporter.isActive('PIN_FAILED'), false)
  reporter.report('PIN_FAILED')
  assert.equal(lines.length, 2)
})

test('HostAdapter pin failures emit only deduplicated version+code diagnostics', async () => {
  const host = createFakeHost()
  host.connect(1, '/home/a')
  host.sessionList.set(sessionList([summary('secret-session-id', { title: 'Secret title' })]))
  host.workspaceList.set(workspaceSnapshot())
  host.status.set(new Map([[sid('secret-session-id'), statusRow('secret-session-id', { running: true })]]))
  host.setPinImpl(() => Promise.reject(new Error('private error details')))
  const adapter = createHostAdapter(host.deps)
  try {
    adapter.attachStatusSource(host.status)
    await flushMicrotasks()
    for (let i = 0; i < 2; i += 1) {
      await assert.rejects(
        adapter.setPinned('secret-session-id', true),
        (error: unknown) => error instanceof HubCommandError && error.code === 'failed',
      )
    }
    assert.deepEqual(host.diagnostics, [`${DIAGNOSTIC_PREFIX} PIN_FAILED`])

    host.setPinImpl(() => Promise.resolve())
    await adapter.setPinned('secret-session-id', true)
    host.workspaceList.set(workspaceSnapshot({ pinnedSessionIds: [sid('secret-session-id')] }))
    await flushMicrotasks()
    host.setUnpinImpl(() => Promise.reject(new Error('private error details')))
    await assert.rejects(
      adapter.setPinned('secret-session-id', false),
      (error: unknown) => error instanceof HubCommandError && error.code === 'failed',
    )
    assert.equal(host.diagnostics.length, 2)
    for (const line of host.diagnostics) {
      assert.equal(line, `${DIAGNOSTIC_PREFIX} PIN_FAILED`)
      assert.equal(line.includes('secret-session-id'), false)
      assert.equal(line.includes('Secret title'), false)
      assert.equal(line.includes('private error details'), false)
      assert.equal(line.includes('/home/'), false)
    }
  } finally {
    adapter.dispose()
  }
})

test('thirty HostAdapter start/dispose cycles leave no subscriptions behind', async () => {
  const host = createFakeHost()
  host.connect(1, '/home/a')
  for (let i = 0; i < 30; i += 1) {
    const adapter = createHostAdapter(host.deps)
    const detach = adapter.attachStatusSource(host.status)
    await flushMicrotasks()
    adapter.dispose()
    detach()
    assert.equal(host.sessionList.listenerCount, 0)
    assert.equal(host.workspaceList.listenerCount, 0)
    assert.equal(host.connectionState.listenerCount, 0)
    assert.equal(host.connectionGeneration.listenerCount, 0)
    assert.equal(host.status.listenerCount, 0)
  }
  assert.equal(host.calls.refresh, 0)
})

test('mount diagnostics reset after recovery and unsubscribe cleanly', async () => {
  const dom = new JSDOM(
    '<!doctype html><html><body><div data-slot="sidebar"><div data-sidebar-scrollport=""><div class="region"></div></div></div></body></html>',
    { pretendToBeVisual: true, url: 'https://test.local/' },
  )
  const doc = dom.window.document
  const sidebar = doc.querySelector<HTMLElement>('[data-slot="sidebar"]')
  const region = doc.querySelector<HTMLElement>('.region')
  assert.ok(sidebar)
  assert.ok(region)
  const lines: string[] = []
  const reporter = createDiagnosticReporter(line => { lines.push(line) })
  const diagnostics: DiagnosticCode[] = []
  const adapter = new MountAdapter({
    doc,
    onTargetChange: () => {},
    onDiagnostic: code => { diagnostics.push(code); reporter.report(code) },
    onDiagnosticRecovered: code => { reporter.reset(code) },
  })
  adapter.start()
  await flush()
  assert.deepEqual(diagnostics, ['ANCHOR_MISSING'])
  assert.equal(lines.length, 1)
  dom.window.dispatchEvent(new dom.window.Event('resize'))
  await flush()
  assert.equal(lines.length, 1)

  const outlet = doc.createElement('div')
  outlet.setAttribute('data-slot', 'sidebar.workspaces')
  region.append(outlet)
  await flush()
  assert.equal(doc.querySelectorAll('[data-dsh-session-hub-host]').length, 1)
  assert.equal(reporter.isActive('ANCHOR_MISSING'), false)

  outlet.remove()
  await flush()
  assert.deepEqual(diagnostics, ['ANCHOR_MISSING', 'ANCHOR_MISSING'])
  assert.equal(lines.length, 2)
  assert.equal(doc.querySelectorAll('[data-dsh-session-hub-host]').length, 0)

  adapter.dispose()
  region.append(outlet)
  await flush()
  assert.equal(doc.querySelectorAll('[data-dsh-session-hub-host]').length, 0)
  assert.equal(lines.length, 2)
})

test('styles are prefix-scoped, ref-counted, and removed on final release', () => {
  const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>')
  const doc = dom.window.document
  assert.doesNotMatch(STYLESHEET_TEXT, /^\s*(?:body|html|\*|:root)\b/m)
  assert.match(STYLESHEET_TEXT, /\.dsh-session-hub-panel\s*\{/)

  const first = installStyles(doc)
  const second = installStyles(doc)
  assert.equal(doc.querySelectorAll(`style[${STYLESHEET_ATTR}]`).length, 1)
  first()
  assert.equal(doc.querySelectorAll(`style[${STYLESHEET_ATTR}]`).length, 1)
  second()
  assert.equal(doc.querySelectorAll(`style[${STYLESHEET_ATTR}]`).length, 0)
  first()
  assert.equal(doc.querySelectorAll(`style[${STYLESHEET_ATTR}]`).length, 0)
})

test('source audit has no polling, history retention, external fetch, or raw HTML injection', () => {
  const files = sourceFiles(join(process.cwd(), 'src'))
  const forbidden: Array<[string, RegExp]> = [
    ['interval timer', /\bsetInterval\s*\(/],
    ['timeout timer', /\bsetTimeout\s*\(/],
    ['session retain call', /\b(?:sessions|sessionsService)\.retain\s*\(/],
    ['raw HTML injection', /dangerouslySetInnerHTML/],
    ['external fetch', /\bfetch\s*\(/],
    ['XMLHttpRequest', /\bXMLHttpRequest\b/],
    ['WebSocket construction', /\bnew\s+WebSocket\s*\(/],
    ['global error listener', /addEventListener\s*\(\s*['"]error['"]/],
  ]
  for (const file of files) {
    const text = readFileSync(file, 'utf8')
    for (const [name, pattern] of forbidden) {
      if (name === 'timeout timer' && file.endsWith('SessionHubPanel.tsx')) {
        // The only timeout allowed in production is the single local-midnight boundary.
        assert.equal(text.split('setTimeout(').length - 1, 1, `one midnight timer expected in ${file}`)
        continue
      }
      assert.equal(pattern.test(text), false, `${name} found in ${file}`)
    }
  }
})
