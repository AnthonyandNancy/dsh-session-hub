import { test, expect, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import {
  dismissDialogsAndWaitForHub,
  EVIDENCE_DIR,
  findChromiumLaunchOptions,
  readPinnedState,
  startTestHost,
  type TestHost,
} from './harness.ts'

test.use({ launchOptions: findChromiumLaunchOptions() })
test.describe.configure({ mode: 'serial' })

const S1 = 'session-11111111-1111-4111-8111-111111111111'
const S2 = 'session-22222222-2222-4222-8222-222222222222'
const S3 = 'session-33333333-3333-4333-8333-333333333333'
const S4 = 'session-44444444-4444-4444-8444-444444444444'
const S5 = 'session-55555555-5555-4555-8555-555555555555'
const LONG_TITLE = 'MDS 管理台前端实现调研：跨工作区会话超长标题省略与悬停完整提示验证'

let host: TestHost

test.beforeAll(async () => {
  mkdirSync(EVIDENCE_DIR, { recursive: true })
  host = await startTestHost({ fakeModelDelayMs: 8000 })
})

test.afterAll(async () => {
  await host.close()
})

async function openHub(page: Page): Promise<string[]> {
  const errors: string[] = []
  page.on('pageerror', error => { errors.push(String(error)) })
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`)
  })
  await page.goto(host.url, { waitUntil: 'domcontentloaded', timeout: 60000 })
  await dismissDialogsAndWaitForHub(page)
  return errors
}

async function panelRows(page: Page): Promise<Array<{ id: string | null; title: string | null; status: string | null }>> {
  return page.locator('.dsh-session-hub-panel [data-session-id]').evaluateAll(rows => rows.map(row => ({
    id: row.getAttribute('data-session-id'),
    title: row.querySelector('.dsh-session-hub-title')?.textContent ?? null,
    status: row.querySelector('.dsh-session-hub-sr-only')?.textContent ?? null,
  })))
}

function unexpectedErrors(errors: readonly string[]): string[] {
  // Host 0.3.0-rc.3 logs this from its native SidebarSessionView when a full page reload
  // disposes the auto-created blank session; it is outside the plugin bundle.
  return errors.filter(error => !error.includes('Sidebar Session opening failed: Error: Session reference'))
}

test('mounts once between More and Workspaces with flat pinned rows and no project leakage', async ({ page }) => {
  const errors = await openHub(page)
  const geometry = await page.evaluate(() => {
    const hostNode = document.querySelector('[data-dsh-session-hub-host]')
    const panel = document.querySelector('.dsh-session-hub-panel')
    const more = [...document.querySelectorAll('[data-slot="sidebar"] button')]
      .find(button => button.textContent?.trim() === '更多')
    const workspaceHeader = document.querySelector('[data-sidebar-workspace-header]')
    const panelRect = panel?.getBoundingClientRect() ?? null
    const moreRect = more?.getBoundingClientRect() ?? null
    const workspaceRect = workspaceHeader?.getBoundingClientRect() ?? null
    return {
      hostCount: document.querySelectorAll('[data-dsh-session-hub-host]').length,
      panelCount: document.querySelectorAll('.dsh-session-hub-panel').length,
      hostNextSlot: hostNode?.nextElementSibling?.getAttribute('data-slot') ?? null,
      panelTop: panelRect?.top ?? null,
      panelBottom: panelRect?.bottom ?? null,
      moreBottom: moreRect?.bottom ?? null,
      workspaceHeaderTop: workspaceRect?.top ?? null,
    }
  })
  expect(geometry.hostCount).toBe(1)
  expect(geometry.panelCount).toBe(1)
  expect(geometry.hostNextSlot).toBe('sidebar.workspaces')
  expect(geometry.moreBottom).not.toBeNull()
  expect(geometry.panelTop).not.toBeNull()
  expect(geometry.workspaceHeaderTop).not.toBeNull()
  expect(geometry.panelTop!).toBeGreaterThanOrEqual(geometry.moreBottom! - 1)
  expect(geometry.panelBottom!).toBeLessThanOrEqual(geometry.workspaceHeaderTop! + 1)

  const tabLabels = await page.locator('.dsh-session-hub-tab').evaluateAll(
    tabs => tabs.map(tab => tab.getAttribute('aria-label')),
  )
  await expect.poll(async () => page.locator('.dsh-session-hub-tab').evaluateAll(tabs => tabs.map(tab => tab.getAttribute('aria-label'))))
    .toEqual(['运行中 0', '已完成 0', '置顶 3'])
  await expect(page.locator('.dsh-session-hub-panel')).toContainText('暂无运行中的会话')
  await page.screenshot({ path: join(EVIDENCE_DIR, 'e2e-running-empty.png') })

  await page.locator('.dsh-session-hub-tab').nth(1).click()
  await expect(page.locator('.dsh-session-hub-tab').nth(1)).toHaveAttribute('aria-label', '已完成 0')
  await expect(page.locator('.dsh-session-hub-panel')).toContainText('今天暂无已完成的会话')

  await page.locator('.dsh-session-hub-tab').nth(2).click()
  await expect(page.locator('.dsh-session-hub-tab').nth(2)).toHaveAttribute('aria-label', '置顶 3')
  await expect.poll(async () => (await panelRows(page)).map(row => row.id))
    .toEqual([S4, S2, S5])
  const rows = await panelRows(page)
  expect(rows.map(row => row.title)).toEqual(['同名会话', '同名会话', '未命名'])
  expect(rows.some(row => row.id === S3)).toBe(false)
  await expect.poll(async () => (await panelRows(page)).map(row => row.status))
    .toEqual(['空闲', '空闲', '空闲'])

  const text = await page.locator('.dsh-session-hub-panel').innerText()
  for (const forbidden of ['Alpha Project', 'Beta Project', 'default-workspace', '已归档会话']) {
    expect(text).not.toContain(forbidden)
  }
  await page.screenshot({ path: join(EVIDENCE_DIR, 'e2e-pinned-light.png') })
  expect(unexpectedErrors(errors)).toEqual([])
})

test('supports keyboard tabs, title tooltip, wheel isolation, dark narrow layout, and collapse restore', async ({ page }) => {
  const errors = await openHub(page)
  const runningTab = page.locator('.dsh-session-hub-tab').first()
  const completedTab = page.locator('.dsh-session-hub-tab').nth(1)
  const pinnedTab = page.locator('.dsh-session-hub-tab').nth(2)

  await runningTab.focus()
  await page.keyboard.press('ArrowRight')
  await expect(completedTab).toHaveAttribute('aria-selected', 'true')
  await expect(completedTab).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(pinnedTab).toHaveAttribute('aria-selected', 'true')
  await expect(pinnedTab).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await expect(completedTab).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('Home')
  await expect(runningTab).toHaveAttribute('aria-selected', 'true')
  await expect(runningTab).toBeFocused()
  await page.keyboard.press('End')
  await expect(pinnedTab).toHaveAttribute('aria-selected', 'true')
  await expect(pinnedTab).toBeFocused()

  await pinnedTab.click()
  const firstPrimary = page.locator('.dsh-session-hub-panel [data-session-id]').first().locator('[data-session-hub-primary]')
  await firstPrimary.hover()
  await expect.poll(async () => await page.locator('[role="tooltip"]:visible').allTextContents())
    .toContain('同名会话')

  const wheel = await page.evaluate(() => {
    const list = document.querySelector('.dsh-session-hub-list')
    const scrollport = document.querySelector('[data-sidebar-scrollport]')
    if (!(list instanceof HTMLElement) || !(scrollport instanceof HTMLElement)) return null
    let bubbled = 0
    const probe = (): void => { bubbled += 1 }
    scrollport.addEventListener('wheel', probe)
    list.dispatchEvent(new WheelEvent('wheel', { deltaY: 60, bubbles: true, cancelable: true }))
    scrollport.removeEventListener('wheel', probe)
    return {
      bubbled,
      overscrollBehavior: getComputedStyle(list).overscrollBehaviorY,
    }
  })
  expect(wheel).not.toBeNull()
  expect(wheel!.bubbled).toBe(0)
  expect(wheel!.overscrollBehavior).toContain('contain')

  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect.poll(async () => page.locator('.dsh-session-hub-pin').first()
    .evaluate(pin => getComputedStyle(pin).transitionDuration)).toMatch(/^0s/)
  await page.emulateMedia({ reducedMotion: 'no-preference' })

  await page.setViewportSize({ width: 760, height: 600 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.waitForTimeout(500)
  const offscreen = await page.locator('.dsh-session-hub-panel')
    .evaluate(panel => panel.getBoundingClientRect().right <= 0)
  if (offscreen) {
    await page.evaluate(() => { document.querySelector<HTMLElement>('[data-sidebar-toggle]')?.click() })
  }
  await expect.poll(async () => page.locator('.dsh-session-hub-panel')
    .evaluate(panel => Math.round(panel.getBoundingClientRect().left)), { timeout: 5000 })
    .toBeGreaterThanOrEqual(0)
  await page.waitForTimeout(250)
  const narrow = await page.evaluate(() => {
    const panel = document.querySelector('.dsh-session-hub-panel')
    const rect = panel?.getBoundingClientRect()
    return {
      innerWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      panelLeft: rect?.left ?? null,
      panelRight: rect?.right ?? null,
      panelWidth: rect?.width ?? null,
      bodyBackground: getComputedStyle(document.body).backgroundColor,
    }
  })
  expect(narrow.scrollWidth).toBeLessThanOrEqual(narrow.innerWidth)
  expect(narrow.panelLeft).not.toBeNull()
  expect(narrow.panelLeft!).toBeGreaterThanOrEqual(0)
  expect(narrow.panelRight!).toBeLessThanOrEqual(narrow.innerWidth)
  expect(narrow.panelWidth!).toBeGreaterThan(200)
  expect(narrow.bodyBackground).not.toBe('rgb(255, 255, 255)')
  await page.screenshot({ path: join(EVIDENCE_DIR, 'e2e-pinned-dark-narrow.png') })

  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 1280, height: 820 })
  await page.emulateMedia({ colorScheme: 'light' })
  await page.waitForTimeout(500)
  const toggle = page.locator('[data-sidebar-toggle]').first()
  await toggle.click()
  await expect(page.locator('[data-dsh-session-hub-host]')).toHaveCount(0)
  await expect(page.locator('.dsh-session-hub-panel')).toHaveCount(0)
  await toggle.click()
  await expect(page.locator('[data-dsh-session-hub-host]')).toHaveCount(1)
  await expect(page.locator('.dsh-session-hub-panel')).toHaveCount(1)
  expect(await page.locator('[data-dsh-session-hub-host]')
    .evaluate(node => node.nextElementSibling?.getAttribute('data-slot'))).toBe('sidebar.workspaces')
  expect(unexpectedErrors(errors)).toEqual([])
})

test('renders English locale copy and empty state', async ({ browser }) => {
  const context = await browser.newContext({
    locale: 'en-US',
    viewport: { width: 1280, height: 820 },
  })
  const page = await context.newPage()
  try {
    const errors = await openHub(page)
    await expect(page.locator('.dsh-session-hub-panel')).toHaveAttribute('aria-label', 'Session hub')
    await expect(page.locator('.dsh-session-hub-tabs')).toHaveAttribute('aria-label', 'Session categories')
    await expect(page.locator('.dsh-session-hub-tab').first()).toHaveAttribute('aria-label', 'Running 0')
    await expect(page.locator('.dsh-session-hub-tab').nth(2)).toHaveAttribute('aria-label', 'Pinned 3')
    await expect(page.locator('.dsh-session-hub-panel')).toContainText('No running sessions')
    await page.screenshot({ path: join(EVIDENCE_DIR, 'e2e-english-light.png') })
    expect(unexpectedErrors(errors)).toEqual([])
  } finally {
    await context.close()
  }
})

test('opens by id, unpins through the host command, and restores the selected tab', async ({ page }) => {
  const errors = await openHub(page)
  await page.locator('.dsh-session-hub-tab').nth(2).click()
  const firstRow = page.locator('.dsh-session-hub-panel [data-session-id]').first()
  await expect(firstRow).toHaveAttribute('data-session-id', S4)
  await firstRow.locator('[data-session-hub-primary]').click()
  await expect.poll(async () => firstRow.locator('[data-session-hub-primary]').getAttribute('aria-current'))
    .toBe('true')
  await expect(firstRow).toHaveClass(/dsh-session-hub-rowSelected/)
  await page.waitForTimeout(800)

  await firstRow.locator('[data-session-hub-pin]').click()
  await expect(page.locator('.dsh-session-hub-tab').nth(2)).toHaveAttribute('aria-label', '置顶 2')
  await expect.poll(() => readPinnedState(host.workspaceFile).includes(S4)).toBe(false)
  await expect.poll(async () => (await panelRows(page)).map(row => row.id)).toEqual([S2, S5])
  await page.waitForTimeout(800)
  await page.screenshot({ path: join(EVIDENCE_DIR, 'e2e-pinned-after-unpin.png') })

  await page.reload({ waitUntil: 'domcontentloaded' })
  await dismissDialogsAndWaitForHub(page)
  await expect(page.locator('.dsh-session-hub-tab').nth(2)).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('.dsh-session-hub-tab').nth(2)).toHaveAttribute('aria-label', '置顶 2')
  expect((await panelRows(page)).map(row => row.id)).toEqual([S2, S5])
  const raw = await page.evaluate(() => localStorage.getItem('dsh.session-hub.preferences.v1'))
  expect(raw).not.toBeNull()
  expect(JSON.parse(raw!)).toEqual({ schemaVersion: 1, activeTab: 'pinned' })
  expect(unexpectedErrors(errors)).toEqual([])
})

test('reflects native pin actions in global pinned order', async ({ page }) => {
  const errors = await openHub(page)
  await expect(page.locator('.dsh-session-hub-tab').nth(2)).toHaveAttribute('aria-label', '置顶 2')
  const nativeRow = page.locator(`[data-slot="sidebar.workspaces"] [data-row-key="session:${S1}"]`)
  if (await nativeRow.count() === 0) {
    await page.locator('[data-slot="sidebar.workspaces"]').getByText('Alpha Project', { exact: true }).first().click()
  }
  await expect(nativeRow).toHaveCount(1)
  await nativeRow.hover()
  await nativeRow.locator('button[aria-label="置顶会话"]').click()
  await expect(page.locator('.dsh-session-hub-tab').nth(2)).toHaveAttribute('aria-label', '置顶 3')
  await page.locator('.dsh-session-hub-tab').nth(2).click()
  await expect.poll(async () => (await panelRows(page)).map(row => row.id)).toEqual([S1, S2, S5])
  expect((await panelRows(page)).map(row => row.title)).toEqual([
    LONG_TITLE,
    '同名会话',
    '未命名',
  ])
  const titleMetrics = await page.locator('.dsh-session-hub-panel [data-session-id]').first()
    .locator('.dsh-session-hub-title')
    .evaluate(title => ({
      scrollWidth: title.scrollWidth,
      clientWidth: title.clientWidth,
      whiteSpace: getComputedStyle(title).whiteSpace,
      textOverflow: getComputedStyle(title).textOverflow,
    }))
  expect(titleMetrics.scrollWidth).toBeGreaterThan(titleMetrics.clientWidth)
  expect(titleMetrics.whiteSpace).toBe('nowrap')
  expect(titleMetrics.textOverflow).toBe('ellipsis')
  const panelMetrics = await page.locator('.dsh-session-hub-panel')
    .evaluate(panel => ({ scrollWidth: panel.scrollWidth, clientWidth: panel.clientWidth }))
  expect(panelMetrics.scrollWidth).toBeLessThanOrEqual(panelMetrics.clientWidth)
  await page.locator('.dsh-session-hub-panel [data-session-id]').first()
    .locator('[data-session-hub-primary]').hover()
  await expect.poll(async () => await page.locator('[role="tooltip"]:visible').allTextContents())
    .toContain(LONG_TITLE)
  await page.screenshot({ path: join(EVIDENCE_DIR, 'e2e-long-title-tooltip.png') })
  expect(readPinnedState(host.workspaceFile)).toEqual([S1, S2, S5])
  expect(unexpectedErrors(errors)).toEqual([])
})

test('adds a genuinely running session, keeps overlap while switching sessions, then removes it after completion', async ({ page }) => {
  const errors = await openHub(page)
  await expect(page.locator('.dsh-session-hub-tab').first()).toHaveAttribute('aria-selected', 'true')
  const textbox = page.locator('[role="textbox"]').first()
  await textbox.waitFor({ state: 'visible', timeout: 15000 })
  if ((await textbox.getAttribute('aria-label'))?.includes('选择工作区') === true) {
    const blank = page.locator('[data-slot="sidebar.workspaces"] [role="treeitem"]', { hasText: '新会话' }).first()
    if (await blank.count() > 0) await blank.click()
    else await page.getByRole('button', { name: /新会话/ }).first().click()
    await expect.poll(async () => (await page.locator('[role="textbox"]').first().getAttribute('aria-label')) ?? '')
      .not.toContain('选择工作区')
  }

  const composer = page.locator('[role="textbox"]').first()
  await composer.click()
  await composer.fill('请确认这次运行测试')
  const send = page.locator('button[aria-label="发送消息"]')
  await expect(send).toBeEnabled()
  await send.click()

  await expect(page.locator('.dsh-session-hub-tab').first()).toHaveAttribute('aria-label', '运行中 1', { timeout: 15000 })
  await expect.poll(async () => (await panelRows(page)).map(row => row.status)).toEqual(['运行中'])
  const rows = await panelRows(page)
  expect(rows).toHaveLength(1)
  expect(rows[0]?.title).toBeTruthy()
  expect(rows[0]?.id).toContain('session-')
  const runningId = rows[0]?.id ?? ''
  await page.screenshot({ path: join(EVIDENCE_DIR, 'e2e-running-active.png') })

  // Pin the running session: it must remain in Running and also appear in Pinned.
  await page.locator('.dsh-session-hub-panel [data-session-id]').first().locator('[data-session-hub-pin]').click()
  await expect(page.locator('.dsh-session-hub-tab').nth(2)).toHaveAttribute('aria-label', '置顶 4')
  await expect(page.locator('.dsh-session-hub-tab').first()).toHaveAttribute('aria-label', '运行中 1')
  await expect.poll(() => readPinnedState(host.workspaceFile)[0]).toBe(runningId)

  // Switch the main view to a session in another workspace; the background row stays visible.
  const alphaGroup = page.locator('[data-slot="sidebar.workspaces"] [data-row-key="workspace:aaaaaaaa-1111-4111-8111-111111111111"]')
  const switchRow = page.locator(`[data-slot="sidebar.workspaces"] [data-row-key="session:${S2}"]`)
  if (await alphaGroup.getAttribute('aria-expanded') !== 'true') {
    await alphaGroup.evaluate(element => { (element as HTMLElement).click() })
  }
  await expect(alphaGroup).toHaveAttribute('aria-expanded', 'true')
  await expect(switchRow).toHaveCount(1)
  await switchRow.click()
  await page.waitForTimeout(250)
  await expect(page.locator('.dsh-session-hub-tab').first()).toHaveAttribute('aria-label', '运行中 1')
  await expect(page.locator('.dsh-session-hub-panel [data-session-id]').first())
    .toHaveAttribute('data-session-id', runningId)

  await expect(page.locator('.dsh-session-hub-tab').first()).toHaveAttribute('aria-label', '运行中 0', { timeout: 30000 })
  await expect(page.locator('.dsh-session-hub-panel [data-session-id]')).toHaveCount(0)
  await expect(page.locator('.dsh-session-hub-panel')).toContainText('暂无运行中的会话')
  await expect(page.locator('.dsh-session-hub-tab').nth(1)).toHaveAttribute('aria-label', '已完成 1', { timeout: 15000 })
  await page.locator('.dsh-session-hub-tab').nth(1).click()
  await expect.poll(async () => (await panelRows(page)).map(row => ({ id: row.id, status: row.status })))
    .toEqual([{ id: runningId, status: '已完成' }])
  expect((await panelRows(page))[0]?.title).toBeTruthy()
  await page.locator('.dsh-session-hub-tab').nth(2).click()
  await expect.poll(async () => (await panelRows(page)).map(row => row.id)).toEqual([runningId, S1, S2, S5])
  await expect(page.locator('.dsh-session-hub-tab').nth(1)).toHaveAttribute('aria-label', '已完成 1')
  await page.waitForTimeout(300)
  await page.screenshot({ path: join(EVIDENCE_DIR, 'e2e-pinned-overlap.png') })
  expect(unexpectedErrors(errors)).toEqual([])
})

test('recovers focus to the next row and the pinned tab while emptying pinned sessions', async ({ page }) => {
  const errors = await openHub(page)
  const pinnedTab = page.locator('.dsh-session-hub-tab').nth(2)
  const initialLabel = await pinnedTab.getAttribute('aria-label') ?? ''
  const initialCount = Number(initialLabel.replace(/\D/g, ''))
  expect(initialCount).toBeGreaterThanOrEqual(1)
  await pinnedTab.click()
  await expect(page.locator('.dsh-session-hub-panel [data-session-id]')).toHaveCount(initialCount)
  const initialVisibleIds = (await panelRows(page))
    .map(row => row.id)
    .filter((id): id is string => id !== null)

  const firstPin = page.locator('.dsh-session-hub-panel [data-session-id]').first().locator('[data-session-hub-pin]')
  await firstPin.focus()
  await page.keyboard.press('Enter')
  await expect(pinnedTab).toHaveAttribute('aria-label', `置顶 ${initialCount - 1}`)
  await expect.poll(async () => page.evaluate(() => {
    const active = document.activeElement
    if (!(active instanceof HTMLElement)) return 'none'
    if (active.hasAttribute('data-session-hub-primary') && active.closest('.dsh-session-hub-list') !== null) {
      return 'next-row'
    }
    if ((active.getAttribute('aria-label') ?? '').includes('描述你想要构建的内容')) return 'composer'
    return `${active.tagName}:${active.getAttribute('aria-label') ?? ''}`
  })).toMatch(/^(next-row|composer)$/)

  for (let remaining = initialCount - 2; remaining >= 0; remaining -= 1) {
    await page.locator('.dsh-session-hub-panel [data-session-id]').first().locator('[data-session-hub-pin]').click()
    await expect(pinnedTab).toHaveAttribute('aria-label', `置顶 ${remaining}`)
  }
  await expect(page.locator('.dsh-session-hub-panel [data-session-id]')).toHaveCount(0)
  await expect(page.locator('.dsh-session-hub-panel')).toContainText('暂无置顶会话')
  await expect.poll(() => readPinnedState(host.workspaceFile)
    .filter(id => initialVisibleIds.includes(id))).toEqual([])
  await expect.poll(async () => page.evaluate(() => {
    const active = document.activeElement
    if (!(active instanceof HTMLElement)) return 'none'
    if (active.getAttribute('role') === 'tab') return 'tab'
    if ((active.getAttribute('aria-label') ?? '').includes('描述你想要构建的内容')) return 'composer'
    return `${active.tagName}:${active.getAttribute('aria-label') ?? ''}`
  })).toMatch(/^(tab|composer)$/)
  await page.screenshot({ path: join(EVIDENCE_DIR, 'e2e-pinned-empty.png') })
  expect(unexpectedErrors(errors)).toEqual([])
})
