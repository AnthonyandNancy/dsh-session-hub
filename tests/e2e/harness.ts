/** Isolated real-DSH Web host harness for Playwright acceptance tests. */

import { chromium, type Page } from '@playwright/test'
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { createServer, type Server } from 'node:http'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { zstdCompressSync, zstdDecompressSync } from 'node:zlib'

const PROJECT_ROOT = resolve(process.cwd())
const DSH_PACKAGE = '@deepseek-ai/dsh@0.3.0-rc.3'
const PNPM = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm'

export const EVIDENCE_DIR = join(PROJECT_ROOT, 'docs', 'evidence')

export interface TestHostOptions {
  readonly stress?: boolean
  readonly fakeModelDelayMs?: number
}

export interface TestHost {
  readonly url: string
  readonly rootDir: string
  readonly homeDir: string
  readonly workspaceFile: string
  readonly pinnedIds: readonly string[]
  readonly sessionCount: number
  close(): Promise<void>
}

export function findChromiumLaunchOptions(): { executablePath?: string } {
  const explicit = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
  if (explicit !== undefined && existsSync(explicit)) return { executablePath: explicit }

  const roots: string[] = []
  if (process.env.LOCALAPPDATA !== undefined) roots.push(join(process.env.LOCALAPPDATA, 'ms-playwright'))
  roots.push(join(homedir(), '.cache', 'ms-playwright'))
  roots.push(join(homedir(), 'Library', 'Caches', 'ms-playwright'))

  const relativeCandidates = [
    join('chrome-win64', 'chrome.exe'),
    join('chrome-win', 'chrome.exe'),
    join('chrome-linux64', 'chrome'),
    join('chrome-linux', 'chrome'),
    join('chrome-mac', 'Chromium.app', 'Contents', 'MacOS', 'Chromium'),
  ]
  for (const root of roots) {
    if (!existsSync(root)) continue
    const dirs = readdirSync(root)
      .filter(name => name.startsWith('chromium-') || name.startsWith('chromium_headless_shell-'))
      .sort()
      .reverse()
    for (const dir of dirs) {
      for (const relative of relativeCandidates) {
        const candidate = join(root, dir, relative)
        if (existsSync(candidate)) return { executablePath: candidate }
      }
      const shellCandidates = [
        join('chrome-headless-shell-win64', 'chrome-headless-shell.exe'),
        join('chrome-headless-shell-win', 'chrome-headless-shell.exe'),
      ]
      for (const relative of shellCandidates) {
        const candidate = join(root, dir, relative)
        if (existsSync(candidate)) return { executablePath: candidate }
      }
    }
  }
  return {}
}

function runPnpm(args: readonly string[], env: NodeJS.ProcessEnv, cwd = PROJECT_ROOT): void {
  const result = spawnSync(PNPM, [...args], {
    cwd,
    env: { ...process.env, ...env },
    encoding: 'utf8',
    shell: process.platform === 'win32',
  })
  if (result.status !== 0) {
    throw new Error(
      `pnpm ${args.join(' ')} failed (${String(result.status)})\n${result.stdout ?? ''}\n${result.stderr ?? ''}`,
    )
  }
}

async function stopProcess(child: ChildProcess | undefined): Promise<void> {
  if (child === undefined || child.exitCode !== null) return
  if (process.platform === 'win32' && child.pid !== undefined) {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
  } else {
    try {
      child.kill('SIGTERM')
    } catch {
      // Process already exited.
    }
  }
  await Promise.race([
    new Promise<void>(resolveExit => {
      if (child.exitCode !== null) resolveExit()
      else child.once('exit', () => resolveExit())
    }),
    new Promise<void>(resolveTimeout => {
      setTimeout(resolveTimeout, 3000)
    }),
  ])
}

async function startDshHost(
  homeDir: string,
  extraEnv: NodeJS.ProcessEnv = {},
): Promise<{ readonly child: ChildProcess; readonly url: string }> {
  return new Promise((resolveHost, rejectHost) => {
    const child = spawn(
      PNPM,
      ['dlx', DSH_PACKAGE, 'web', '--no-open', '--host', '127.0.0.1', '--port', '0'],
      {
        cwd: PROJECT_ROOT,
        env: {
          ...process.env,
          DSH_HOME: homeDir,
          DSH_TELEMETRY_DISABLED: '1',
          ...extraEnv,
        },
        stdio: ['ignore', 'pipe', 'pipe'],
        shell: process.platform === 'win32',
      },
    )
    let output = ''
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      void stopProcess(child)
      rejectHost(new Error(`DSH web did not print a URL in time:\n${output}`))
    }, 60000)

    const onData = (chunk: Buffer): void => {
      output += chunk.toString('utf8')
      if (settled) return
      const match = /dsh web: (http:\/\/\S+)/.exec(output)
      if (match?.[1] !== undefined) {
        settled = true
        clearTimeout(timer)
        resolveHost({ child, url: match[1] })
      }
    }
    child.stdout?.on('data', onData)
    child.stderr?.on('data', onData)
    child.on('error', (error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      rejectHost(error)
    })
    child.on('exit', (code) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      rejectHost(new Error(`DSH web exited early (${String(code)}):\n${output}`))
    })
  })
}

function ensureTarball(): string {
  const distDir = join(PROJECT_ROOT, 'dist')
  mkdirSync(distDir, { recursive: true })
  const manifest = JSON.parse(readFileSync(join(PROJECT_ROOT, 'package.json'), 'utf8')) as { version: string }
  runPnpm(['pack', '--pack-destination', distDir], {})
  const tarball = join(distDir, `dsh-session-hub-${manifest.version}.tgz`)
  if (!existsSync(tarball)) throw new Error(`expected tarball at ${tarball}`)
  return tarball.replaceAll('\\', '/')
}

function projectKey(cwd: string): string {
  let readable = ''
  let separatorRun = false
  for (let i = 0; i < cwd.length; i += 1) {
    const ch = cwd.charAt(i)
    const code = cwd.charCodeAt(i)
    if (ch === '/' || code === 92 || ch === ':') {
      if (!separatorRun) readable += '-'
      separatorRun = true
    } else if (ch !== '~' && /^[A-Za-z0-9._-]$/.test(ch)) {
      readable += ch
      separatorRun = false
    } else {
      readable += `~${code.toString(16).toUpperCase().padStart(4, '0')}`
      separatorRun = false
    }
  }
  return `--${(readable.replace(/^-+/, '') || 'root').slice(0, 251)}--`
}

async function waitFor(condition: () => boolean, timeoutMs: number, label: string): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (condition()) return
    await new Promise(resolveDelay => setTimeout(resolveDelay, 150))
  }
  throw new Error(`timed out waiting for ${label}`)
}

interface SeedSession {
  readonly id: string
  readonly workspaceTitle: string
  readonly cwd: string
  readonly title: string | null
  readonly promptAt: number
}

interface SeedWorkspace {
  readonly id: string
  readonly title: string
  readonly path: string
  readonly sessionIds: string[]
}

function seedProfile(
  homeDir: string,
  homeWin: string,
  stress: boolean,
): { readonly workspaceFile: string; readonly pinnedIds: readonly string[]; readonly sessionCount: number } {
  const workspaceFile = join(homeDir, 'storages', 'workspace.json')
  const workspaceData = JSON.parse(readFileSync(workspaceFile, 'utf8')) as {
    global: {
      initialized: boolean
      workspaceIds: string[]
      archivedSessionIds: string[]
      pinnedSessionIds: string[]
      defaultWorkspaceId: string
    }
    tables: { workspaces: Record<string, { path: string; title: string; sessionIds: string[]; createdAt: string; updatedAt: string }> }
  }
  const projDir = join(homeDir, 'storages', 'session_projcache', 'sessions')
  const projFiles = readdirSync(projDir).filter(name => name.endsWith('.json'))
  const defaultWsId = workspaceData.global.defaultWorkspaceId
  const defaultWs = workspaceData.tables.workspaces[defaultWsId]
  if (defaultWs === undefined) throw new Error('default workspace missing in isolated host')
  const templateId = defaultWs.sessionIds[0] ?? projFiles[0]?.replace(/\.json$/, '')
  if (templateId === undefined) throw new Error('host did not create a session template')

  const templateCache = JSON.parse(readFileSync(join(projDir, `${templateId}.json`), 'utf8')) as {
    record: {
      identity: { cwd: string; createdAt: number }
      rows: Record<string, { ver: number; seq: number; val: unknown }>
    }
  }
  const templateLogPath = join(homeDir, 'sessions', projectKey(defaultWs.path), templateId, 'session.v4.jsonl.zstd')
  const templateHeader = JSON.parse(
    zstdDecompressSync(readFileSync(templateLogPath)).toString('utf8').split('\n')[0] ?? '{}',
  ) as Record<string, unknown>

  const baseTime = 1797817000000
  const workspaces: SeedWorkspace[] = []
  const sessions: SeedSession[] = []

  if (!stress) {
    const alphaWin = join(homeWin, 'workspaces', 'alpha')
    const betaWin = join(homeWin, 'workspaces', 'beta')
    const alphaTitle = 'Alpha Project'
    const betaTitle = 'Beta Project'
    workspaces.push(
      { id: 'aaaaaaaa-1111-4111-8111-111111111111', title: alphaTitle, path: alphaWin, sessionIds: [] },
      { id: 'bbbbbbbb-2222-4222-8222-222222222222', title: betaTitle, path: betaWin, sessionIds: [] },
    )
    sessions.push(
      { id: 'session-11111111-1111-4111-8111-111111111111', workspaceTitle: alphaTitle, cwd: alphaWin, title: 'MDS 管理台前端实现调研：跨工作区会话超长标题省略与悬停完整提示验证', promptAt: baseTime + 5000 },
      { id: 'session-22222222-2222-4222-8222-222222222222', workspaceTitle: alphaTitle, cwd: alphaWin, title: '同名会话', promptAt: baseTime + 4000 },
      { id: 'session-33333333-3333-4333-8333-333333333333', workspaceTitle: betaTitle, cwd: betaWin, title: '已归档会话', promptAt: baseTime + 3000 },
      { id: 'session-44444444-4444-4444-8444-444444444444', workspaceTitle: betaTitle, cwd: betaWin, title: '同名会话', promptAt: baseTime + 2000 },
      { id: 'session-55555555-5555-4555-8555-555555555555', workspaceTitle: alphaTitle, cwd: alphaWin, title: null, promptAt: baseTime + 1000 },
    )
    workspaceData.global.pinnedSessionIds = [sessions[3]!.id, sessions[1]!.id, sessions[4]!.id]
    workspaceData.global.archivedSessionIds = [sessions[2]!.id]
  } else {
    const workspaceCount = 100
    const perWorkspace = 10
    let sessionIndex = 0
    for (let w = 0; w < workspaceCount; w += 1) {
      const title = `Workspace ${String(w + 1).padStart(3, '0')}`
      const wsPath = join(homeWin, 'workspaces', `ws-${String(w).padStart(3, '0')}`)
      const id = `10000000-0000-4000-8000-${w.toString(16).padStart(12, '0')}`
      const workspace: SeedWorkspace = { id, title, path: wsPath, sessionIds: [] }
      for (let s = 0; s < perWorkspace; s += 1) {
        const hex = sessionIndex.toString(16).padStart(12, '0')
        const sessionId = `session-20000000-0000-4000-8000-${hex}`
        const sessionTitle = sessionIndex % 17 === 0 ? null : sessionIndex % 10 === 0 ? '同名会话' : `Synthetic session ${sessionIndex + 1}`
        sessions.push({ id: sessionId, workspaceTitle: title, cwd: wsPath, title: sessionTitle, promptAt: baseTime + sessionIndex * 10 })
        workspace.sessionIds.push(sessionId)
        sessionIndex += 1
      }
      workspaces.push(workspace)
    }
    workspaceData.global.pinnedSessionIds = sessions.slice(0, 100).map(session => session.id).reverse()
    workspaceData.global.archivedSessionIds = sessions.slice(-20).map(session => session.id)
  }

  for (const workspace of workspaces) {
    mkdirSync(join(homeDir, 'workspaces', basename(workspace.path)), { recursive: true })
    workspaceData.tables.workspaces[workspace.id] = {
      path: workspace.path,
      title: workspace.title,
      sessionIds: workspace.sessionIds,
      createdAt: new Date(baseTime).toISOString(),
      updatedAt: new Date(baseTime + 10000).toISOString(),
    }
    workspaceData.global.workspaceIds.push(workspace.id)
  }

  const byWorkspace = new Map(workspaces.map(workspace => [workspace.title, workspace]))
  for (const session of sessions) {
    const workspace = byWorkspace.get(session.workspaceTitle)
    if (workspace === undefined) throw new Error(`workspace not found for ${session.id}`)
    if (!workspace.sessionIds.includes(session.id)) workspace.sessionIds.push(session.id)
    const sessionDir = join(homeDir, 'sessions', projectKey(session.cwd), session.id)
    mkdirSync(sessionDir, { recursive: true })
    const header = { ...templateHeader, id: session.id, createdAt: session.promptAt, cwd: session.cwd }
    writeFileSync(join(sessionDir, 'session.v4.jsonl.zstd'), zstdCompressSync(Buffer.from(`${JSON.stringify(header)}\n`)))
    const cache = JSON.parse(JSON.stringify(templateCache)) as typeof templateCache
    cache.record.identity.cwd = session.cwd
    cache.record.identity.createdAt = session.promptAt
    cache.record.rows.title = { ver: 1, seq: 2, val: session.title }
    cache.record.rows.sessionListMetadata = { ver: 1, seq: 2, val: { blank: false, lastPromptAt: session.promptAt } }
    cache.record.rows.workingDirectory = { ver: 3, seq: 2, val: session.cwd }
    const agentTeam = cache.record.rows.agentTeam
    if (agentTeam !== undefined) {
      const value = agentTeam.val as Record<string, unknown>
      agentTeam.val = { ...value, id: session.id }
    }
    const feedback = cache.record.rows.messageFeedback
    if (feedback !== undefined) {
      const value = feedback.val as Record<string, unknown>
      feedback.val = { ...value, owner: session.id }
    }
    writeFileSync(join(projDir, `${session.id}.json`), JSON.stringify(cache))
  }

  writeFileSync(workspaceFile, JSON.stringify(workspaceData, null, 2))
  return {
    workspaceFile,
    pinnedIds: workspaceData.global.pinnedSessionIds,
    sessionCount: sessions.length,
  }
}

interface FakeModelServer {
  readonly port: number
  close(): Promise<void>
}

async function startFakeModelServer(delayMs: number): Promise<FakeModelServer> {
  let requestCount = 0
  const server: Server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    if (req.method === 'GET' && url.pathname.endsWith('/models')) {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ object: 'list', data: [{ id: 'fake-model', object: 'model', created: 1, owned_by: 'test' }] }))
      return
    }
    if (req.method === 'POST' && url.pathname.endsWith('/chat/completions')) {
      let body = ''
      for await (const chunk of req) body += chunk
      let parsed: { stream?: unknown; model?: unknown } = {}
      try {
        parsed = JSON.parse(body) as { stream?: unknown; model?: unknown }
      } catch {
        parsed = {}
      }
      requestCount += 1
      await new Promise(resolveDelay => setTimeout(resolveDelay, delayMs))
      const created = Math.floor(Date.now() / 1000)
      const model = typeof parsed.model === 'string' ? parsed.model : 'fake-model'
      if (parsed.stream === true) {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' })
        res.write(`data: ${JSON.stringify({ id: 'chatcmpl-test', object: 'chat.completion.chunk', created, model, choices: [{ index: 0, delta: { role: 'assistant', content: '测试完成' }, finish_reason: null }] })}\n\n`)
        res.write(`data: ${JSON.stringify({ id: 'chatcmpl-test', object: 'chat.completion.chunk', created, model, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 4, total_tokens: 14 } })}\n\n`)
        res.write('data: [DONE]\n\n')
        res.end()
      } else {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ id: 'chatcmpl-test', object: 'chat.completion', created, model, choices: [{ index: 0, message: { role: 'assistant', content: '测试完成' }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 4, total_tokens: 14 } }))
      }
      void requestCount
      return
    }
    res.statusCode = 404
    res.end('not found')
  })
  await new Promise<void>((resolveListen, rejectListen) => {
    server.once('error', rejectListen)
    server.listen(0, '127.0.0.1', () => resolveListen())
  })
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('fake model server did not bind a TCP port')
  return {
    port: address.port,
    close: () => new Promise<void>(resolveClose => { server.close(() => resolveClose()) }),
  }
}

function writeFakeModelPatch(homeDir: string, port: number): void {
  const patchPath = join(homeDir, 'profiles', 'web', 'cordis.patch.yml')
  writeFileSync(patchPath, [
    '- id: agent-default-model',
    '  name: "@deepseek-ai/dsh-agent-default-model"',
    '  config:',
    '    provider: session-hub-test',
    '    model: fake-model',
    '- insert:',
    '    - id: llm-pi-ai-session-hub-test',
    '      name: "@deepseek-ai/dsh-llm-pi-ai/provider"',
    '      config:',
    '        provider: session-hub-test',
    '        displayName: Session Hub Test',
    '        apiKeyEnv: SESSION_HUB_TEST_API_KEY',
    '        api: openai-completions',
    `        baseURL: http://127.0.0.1:${port}/v1`,
    '        models:',
    '          - id: fake-model',
    '            name: Fake Model',
    '            contextWindow: 100000',
    '            maxTokens: 4096',
    '',
  ].join('\n'))
}

/**
 * Start an isolated DSH Web host with synthetic sessions and a local fake model.
 * Never reads or writes the user's production DSH_HOME.
 */
export async function startTestHost(options: TestHostOptions = {}): Promise<TestHost> {
  const rootDir = mkdtempSync(join(tmpdir(), 'dsh-session-hub-e2e-'))
  const homeDir = join(rootDir, 'home')
  mkdirSync(homeDir, { recursive: true })
  let child: ChildProcess | undefined
  let fakeServer: FakeModelServer | undefined
  let initChild: ChildProcess | undefined

  try {
    const tarball = ensureTarball()
    runPnpm(['dlx', DSH_PACKAGE, 'web', '--help'], { DSH_HOME: homeDir })
    runPnpm(['dlx', DSH_PACKAGE, 'plugin', '--profile', 'web', 'add', tarball], { DSH_HOME: homeDir })

    // Boot once in a browser so the Host creates its real default workspace/session templates.
    const initHost = await startDshHost(homeDir)
    initChild = initHost.child
    const browser = await chromium.launch({ headless: true, ...findChromiumLaunchOptions() })
    try {
      const page = await browser.newPage({ viewport: { width: 1280, height: 820 }, locale: 'zh-CN' })
      await page.goto(initHost.url, { waitUntil: 'domcontentloaded', timeout: 60000 })
      await waitFor(
        () => {
          const workspace = join(homeDir, 'storages', 'workspace.json')
          const projDir = join(homeDir, 'storages', 'session_projcache', 'sessions')
          return existsSync(workspace)
            && existsSync(projDir)
            && readdirSync(projDir).some(name => name.endsWith('.json'))
        },
        30000,
        'host default session template',
      )
    } finally {
      await browser.close()
      await stopProcess(initChild)
      initChild = undefined
    }

    const homeWin = homeDir.replaceAll('/', '\\')
    const seeded = seedProfile(homeDir, homeWin, options.stress === true)
    const fakeDelay = options.fakeModelDelayMs ?? 8000
    fakeServer = await startFakeModelServer(fakeDelay)
    writeFakeModelPatch(homeDir, fakeServer.port)

    const finalHost = await startDshHost(homeDir, { SESSION_HUB_TEST_API_KEY: 'test-key' })
    child = finalHost.child

    let closed = false
    return {
      url: finalHost.url,
      rootDir,
      homeDir,
      workspaceFile: seeded.workspaceFile,
      pinnedIds: seeded.pinnedIds,
      sessionCount: seeded.sessionCount,
      async close(): Promise<void> {
        if (closed) return
        closed = true
        await stopProcess(child)
        child = undefined
        await fakeServer?.close()
        fakeServer = undefined
        const normalized = resolve(rootDir)
        if (
          normalized.startsWith(resolve(tmpdir()))
          && basename(normalized).startsWith('dsh-session-hub-e2e-')
          && existsSync(normalized)
          && statSync(normalized).isDirectory()
        ) {
          rmSync(normalized, { recursive: true, force: true })
        }
      },
    }
  } catch (error) {
    await stopProcess(child)
    await stopProcess(initChild)
    await fakeServer?.close()
    rmSync(rootDir, { recursive: true, force: true })
    throw error
  }
}

/**
 * Dismiss first-run Host dialogs and wait until the Session Hub panel is ready.
 */
export async function dismissDialogsAndWaitForHub(page: Page): Promise<void> {
  const deadline = Date.now() + 35000
  let quiet = 0
  while (Date.now() < deadline) {
    const state = await page.evaluate(() => {
      const dialog = document.querySelector('[role="dialog"]')
      const buttons = dialog === null ? [] : [...dialog.querySelectorAll<HTMLButtonElement>('button')]
      const hasContinue = buttons.some(button => button.textContent?.trim() === '继续' && !button.disabled)
      const panel = document.querySelector('.dsh-session-hub-panel')
      const ready = panel !== null && !panel.textContent?.includes('正在加载会话')
      return { hasDialog: dialog !== null, hasContinue, ready }
    })
    if (state.hasContinue) {
      await page.locator('[role="dialog"] button:has-text("继续"):not([disabled])').first().click({ timeout: 5000 }).catch(() => {})
      quiet = 0
      await page.waitForTimeout(250)
      continue
    }
    if (state.hasDialog) {
      await page.keyboard.press('Escape')
      quiet = 0
      await page.waitForTimeout(250)
      continue
    }
    if (state.ready) {
      quiet += 1
      if (quiet >= 4) return
    } else {
      quiet = 0
    }
    await page.waitForTimeout(300)
  }
  throw new Error('Session Hub did not become ready in the isolated host')
}

export function readPinnedState(workspaceFile: string): readonly string[] {
  const data = JSON.parse(readFileSync(workspaceFile, 'utf8')) as {
    global: { pinnedSessionIds: string[] }
  }
  return data.global.pinnedSessionIds
}
