import { test, expect } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { cpus, release, totalmem } from 'node:os'
import { join } from 'node:path'
import {
  dismissDialogsAndWaitForHub,
  EVIDENCE_DIR,
  findChromiumLaunchOptions,
  startTestHost,
  type TestHost,
} from './harness.ts'

test.use({ launchOptions: findChromiumLaunchOptions() })
test.describe.configure({ mode: 'serial' })

let host: TestHost

test.beforeAll(async () => {
  mkdirSync(EVIDENCE_DIR, { recursive: true })
  host = await startTestHost({ stress: true, fakeModelDelayMs: 1000 })
})

test.afterAll(async () => {
  await host.close()
})

function percentile(values: readonly number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b)
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
  return sorted[index] ?? 0
}

test('measures large pinned dataset, tab switching, and 30 collapse/restore cycles', async ({ page }) => {
  const loadStarted = Date.now()
  await page.goto(host.url, { waitUntil: 'domcontentloaded', timeout: 60000 })
  await dismissDialogsAndWaitForHub(page)
  const initialReadyMs = Date.now() - loadStarted

  expect(host.sessionCount).toBe(1000)
  expect(host.pinnedIds).toHaveLength(100)
  await expect(page.locator('.dsh-session-hub-tab').first()).toHaveAttribute('aria-label', '运行中 0')
  await expect(page.locator('.dsh-session-hub-tab').nth(2)).toHaveAttribute('aria-label', '置顶 100')
  await page.locator('.dsh-session-hub-tab').nth(2).click()
  await expect(page.locator('.dsh-session-hub-tab').nth(2)).toHaveAttribute('aria-label', '置顶 100')
  await expect(page.locator('.dsh-session-hub-panel [data-session-id]')).toHaveCount(100)

  const listMetrics = await page.locator('.dsh-session-hub-list').evaluate(list => {
    const panel = document.querySelector('.dsh-session-hub-panel')
    const rect = panel?.getBoundingClientRect()
    return {
      scrollHeight: list.scrollHeight,
      clientHeight: list.clientHeight,
      overflowY: getComputedStyle(list).overflowY,
      panelBottom: rect?.bottom ?? null,
      innerHeight: window.innerHeight,
    }
  })
  expect(listMetrics.scrollHeight).toBeGreaterThan(listMetrics.clientHeight)
  expect(listMetrics.clientHeight).toBeLessThanOrEqual(4 * 32)
  expect(listMetrics.overflowY).toBe('auto')
  expect(listMetrics.panelBottom).not.toBeNull()
  expect(listMetrics.panelBottom!).toBeLessThanOrEqual(listMetrics.innerHeight)

  await page.locator('.dsh-session-hub-list').hover()
  const beforeWheel = await page.evaluate(() => ({
    list: document.querySelector('.dsh-session-hub-list')?.scrollTop ?? 0,
    sidebar: document.querySelector('[data-sidebar-scrollport]')?.scrollTop ?? 0,
  }))
  await page.mouse.wheel(0, 180)
  await page.waitForTimeout(250)
  const afterWheel = await page.evaluate(() => ({
    list: document.querySelector('.dsh-session-hub-list')?.scrollTop ?? 0,
    sidebar: document.querySelector('[data-sidebar-scrollport]')?.scrollTop ?? 0,
  }))
  expect(afterWheel.list).toBeGreaterThan(beforeWheel.list)
  expect(afterWheel.sidebar).toBe(beforeWheel.sidebar)

  const tabSamples = await page.evaluate(async () => {
    const tabs = [...document.querySelectorAll<HTMLButtonElement>('.dsh-session-hub-tab')]
    const running = tabs[0]
    const completed = tabs[1]
    const pinned = tabs[2]
    if (running === undefined || completed === undefined || pinned === undefined) return []
    const samples: number[] = []
    for (let index = 0; index < 20; index += 1) {
      const target = index % 3 === 0 ? running : index % 3 === 1 ? completed : pinned
      const start = performance.now()
      target.click()
      await new Promise<void>(resolveFrame => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => resolveFrame())
        })
      })
      samples.push(performance.now() - start)
    }
    return samples
  })
  expect(tabSamples).toHaveLength(20)
  const tabSwitchP95Ms = percentile(tabSamples, 95)

  // Restore pinned tab selected, then perform 30 collapse/restore cycles.
  await page.locator('.dsh-session-hub-tab').nth(2).click()
  for (let cycle = 0; cycle < 30; cycle += 1) {
    const toggle = page.locator('[data-sidebar-toggle]').first()
    await expect(page.locator('[data-sidebar-animating]')).toHaveCount(0)
    await toggle.click()
    await expect(page.locator('[data-dsh-session-hub-host]')).toHaveCount(0)
    await expect(page.locator('[data-sidebar-animating]')).toHaveCount(0)
    await toggle.click()
    await expect(page.locator('[data-dsh-session-hub-host]')).toHaveCount(1)
    await expect(page.locator('[data-sidebar-animating]')).toHaveCount(0)
  }
  const residue = await page.evaluate(() => ({
    hosts: document.querySelectorAll('[data-dsh-session-hub-host]').length,
    panels: document.querySelectorAll('.dsh-session-hub-panel').length,
    styles: document.querySelectorAll('style[data-dsh-session-hub-style]').length,
    nextSlot: document.querySelector('[data-dsh-session-hub-host]')?.nextElementSibling?.getAttribute('data-slot') ?? null,
  }))
  expect(residue).toEqual({ hosts: 1, panels: 1, styles: 1, nextSlot: 'sidebar.workspaces' })

  const report = {
    hostVersion: '0.3.0-rc.3',
    runtime: 'DSH Web (isolated DSH_HOME)',
    platform: process.platform,
    osRelease: release(),
    cpu: cpus()[0]?.model ?? 'unknown',
    totalMemoryGb: Math.round((totalmem() / (1024 ** 3)) * 10) / 10,
    dataset: {
      workspaces: 100,
      sessions: host.sessionCount,
      pinned: host.pinnedIds.length,
      running: 0,
    },
    initialReadyMs,
    tabSwitchSamplesMs: tabSamples.map(value => Math.round(value * 100) / 100),
    tabSwitchP95Ms: Math.round(tabSwitchP95Ms * 100) / 100,
    listScroll: {
      scrollHeight: listMetrics.scrollHeight,
      clientHeight: listMetrics.clientHeight,
      wheelDeltaPx: afterWheel.list - beforeWheel.list,
      sidebarScrollTopUnchanged: afterWheel.sidebar === beforeWheel.sidebar,
    },
    snapshotToUi: {
      status: 'BLOCKED',
      reason: '100 simultaneously running live agents are not available in the isolated Web fixture',
      p95Ms: null,
    },
    lifecycle: {
      cycles: 30,
      ...residue,
    },
  }
  writeFileSync(join(EVIDENCE_DIR, 'perf-result.json'), `${JSON.stringify(report, null, 2)}\n`)

  expect(tabSwitchP95Ms).toBeLessThanOrEqual(100)
})
