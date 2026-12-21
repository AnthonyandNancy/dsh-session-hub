# Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan step-by-step. Steps use checkbox (`- [ ]`) syntax for tracking.
>
> **Plan date:** 2026-12-21  
> **Target host:** `@deepseek-ai/dsh-desktop-runtime@0.3.0-rc.3`, `@deepseek-ai/dsh@0.3.0-rc.3`  
> **Specification:** `dsh-session-hub-implementation-v1.1.md` (V1.1 supersedes V1.0)  
> **Workspace state at plan creation:** only the two implementation-spec Markdown files exist; there is no existing plugin source code.

**Architecture:** Build a standalone DSH 0.3.0-rc.3 browser plugin that is a read-only projection over the Host's authoritative Session catalog, Session status table, and Workspace pin/archive sets. A single `HostAdapter` owns all host subscriptions and commands; pure model modules derive a flat, workspace-free session view; a renderless `shell.overlay` entry mounts a React Portal into the Sidebar's `.regionArea` immediately before `[data-slot="sidebar.workspaces"]`; native `uiWorkspace` commands perform open/pin/unpin so Native UI and plugin stay consistent.

**Tech Stack:** TypeScript, React 19.3.1 + ReactDOM 19.3.1 (host shared singletons provided by `@deepseek-ai/dsh-client-ui-react@0.3.0-rc.3`), Cordis client plugin lifecycle, DSH 0.3.0-rc.3 client modules (`window.__ModuleLoader__.load`), tsdown, Node test runner, jsdom, Playwright, scoped injected CSS (no global reset).

**Global Constraints:**

- Target exactly DSH `0.3.0-rc.3`; do not guess or support untested DSH versions.
- Session entities only: no workspace/project rows, labels, paths, icons, grouping, or project-level sorting in UI types, selectors, or component props.
- Host is the sole authority for sessions, pin state, archive state, running/waiting state, and navigation. Do not create a plugin database, server endpoint, background poller, or plugin-owned pin set.
- The panel itself must not create periodic API requests or load conversation history; only user-triggered native open/pin/unpin commands and a single reconnect baseline join are allowed.
- Do not modify host source, host `sidebar.workspaces` occupant, native session rows, search, drag, archive, deletion, selection stores, or third-party plugins.
- Do not read or persist session content, prompts, titles, IDs, workspace paths, credentials, or tokens in preferences/logs.
- Render session titles as React text only; never use `dangerouslySetInnerHTML`, telemetry, or external network calls.
- Reuse shared host React/ReactDOM and UI primitives; do not bundle a second React.
- Use only verified public host slots/services/hooks and the verified DOM anchors; fail safe (no mount) when the anchor is missing/ambiguous or layout validation fails.
- Respect host accessibility, keyboard, reduced-motion, light/dark theme, IME/localization, and sidebar fold/drawer behavior.
- Keep changes strictly within this plan. Any discovered scope expansion requires a Plan Adjustment and approval before continuing.

## 1. Goal

### 1.1 本次修改目标

从当前空工程创建可安装的 `dsh-session-hub` 独立客户端插件，在 DSH 侧栏「更多」下方、「工作区」标题上方增加一个纯会话双 Tab 收纳面板：

- 「运行中」Tab：汇总当前 Host 中符合资格的活动/等待会话，跨工作区、不受展开状态或当前选中会话限制。
- 「置顶」Tab：仅展示原生置顶集合与符合资格会话的交集，按宿主权威全局置顶顺序平铺。
- 两 Tab 均为单行平铺会话列表；支持打开原会话、原生置顶/取消置顶、计数、空态、加载/过期状态、键盘与可访问性。
- 所有状态实时跟随宿主增量更新；断线保留最后可信列表并标过期、暂停写操作；重连后按新连接代际重建。
- 交付源码、自动化测试、真实宿主验收证据和可安装包。

### 1.2 不包含

- 不实现 V1.0 已废弃的工作区归属副标题、项目/工作区分组、树形层级、项目计数、项目路径或按项目排序。
- 不新增或接管工作区、会话、搜索、拖拽排序、归档、删除、重命名、终止任务、调度、通知中心、设置页或主内容区。
- 不建立插件私有置顶数据、会话数据库、后端服务、HTTP 端点、MCP、模型工具或遥测。
- 不修改宿主源码、宿主 `sidebar.workspaces` 组件或任何第三方皮肤/侧栏插件。
- 不实现超出 zh/en 的语言包。
- 不承诺 DSH `0.3.0-rc.3` 之外的版本兼容。

### 1.3 成功标准

- 构建产生可安装包，包含 `cordis.patch.yml`、最小 Host 入口 `lib/index.js`、符合 0.3.0 `__ModuleLoader__` 协议的 `lib/client.js`。
- 在隔离测试 Profile 中安装后，面板精确位于「更多」下方、原生「工作区」标题上方，只有一个实例，且原生工作区列表、搜索、拖拽、归档与滚动均无回归。
- 两 Tab 的成员、计数、排序、重叠、空态、过期态和原生同步满足 V1.1 第 3、6、10、11 节；任何项目/工作区实体和名称均不出现在插件 UI、类型或数据模型中。
- 网络/权限/并发/重连/锚点异常/折叠抽屉/HMR/卸载等边界行为安全降级且无残留。
- 单元测试、集成测试、类型检查、lint、构建、真实 Web GUI 验收通过；无法执行的 Desktop/第三方插件场景如实记录为 `BLOCKED`，不得伪造 PASS。

## 2. Current Understanding

### 2.1 当前实现方式

- 工作区没有既有插件代码；当前功能全部由 DSH 原生客户端实现。
- 侧栏：`@deepseek-ai/dsh-client-ui-sidebar/src/client/SidebarRoot.tsx` 渲染全局面板导航（含「更多」），随后在同一 `.scrollArea` 的 `.regionArea` 中渲染单槽 `sidebar.workspaces`。`ui-workspace` 的 `WorkspaceBrowser` 占用该槽并渲染「工作区」标题、搜索、筛选及会话列表。
- 没有官方 slot 位于「更多」和工作区标题之间；`sidebar.workspaces` 为 `single`，直接 shadow 会替换原生浏览器，禁止采用。
- 渲染器为每个 slot 输出布局中性的 `[data-slot="<key>"]` 包裹节点（`display: contents`）；展开态侧栏的滚动视口带 `[data-sidebar-scrollport]`，折叠/关闭抽屉时移除。
- `SidebarRoot` 的 `scroll-handoff.ts` 在 `.scrollArea` 上安装原生 `wheel` 冒泡监听；插件列表若不自行隔离滚轮事件，会被宿主拿去滚动侧栏视口和原生列表。

### 2.2 涉及模块

**宿主只读依赖（不修改）：**

- `@deepseek-ai/dsh-client-ui-sidebar`：`SidebarRoot.tsx`、`contract/slots.ts`、`scroll-handoff.ts`、`SidebarRoot.module.css`。
- `@deepseek-ai/dsh-client-ui-workspace`：`WorkspaceBrowser.tsx`、`Rows.tsx`、`PinSession.tsx`、`navigation.ts`、`tree.ts`（资格/状态/`currentRowSessionId` 语义）。
- `@deepseek-ai/dsh-client-ui-session-status` 与 `ui-session`：`UiSessionStatus`、`SessionStatusSnapshot`、pending interactions、root `useSessionStatus`、`useSessionAccess`。
- `@deepseek-ai/dsh-client-ui-layout`：`AppFrame`、`shell.overlay`、`panelInfo`、`usePanelInfo`。
- `@deepseek-ai/dsh-client-ui-renderer` 与 `ui-slots`：`[data-slot]` 锚点、`display: contents`、`SlotErrorBoundary`、`ctx.slots.inject/register/subscribe`。
- `@deepseek-ai/dsh-api-session-controller`：`ISessions.list`、`SessionListState`、`sessions.refresh()`、`handleConnected()` 自动重拉。
- `@deepseek-ai/dsh-api-workspace-controller`：`IWorkspaces.list`、`WorkspaceSnapshot`、`state/phase`。
- `@deepseek-ai/dsh-client-connection`：`ctx.connection.state`、`ctx.connection.generation`、`connection/reset`。
- `@deepseek-ai/dsh-client-ui-react`：`immediately` 共享模块提供者，实际提供 `react`、`react/jsx-runtime`、`react-dom`、`react-dom/client`（均为 19.3.1）以及 `@tanstack/react-virtual` 3.14.10；插件 bundle 必须把这些 id 留给模块表。
- `@deepseek-ai/dsh-client-ui-primitives`：`Tooltip`、`StateDot`、`IconPinOutlineRegular`、`IconPinFillRegular` 等。

**当前 Profile 中需要共存验证的第三方插件：**

- `@anthony/dsh-codex-style@0.6.0`：会以更低 priority 注册 `sidebar.workspaces` 并通过 Portal/JS 改造侧栏 DOM。
- `dsh-claude-style@0.23.4` / `dsh-claude-style-lite`：会通过 JS/CSS 改造侧栏和会话行 DOM。
- `dsh-plugin-archived-sessions`、`dsh-shell-selector`、`dsh-perf-freeze`。

### 2.3 数据流 / 调用链

1. Host `ClientWorkspaceModel` 通过 Workspace follow stream 维护 `WorkspaceSnapshot`：
   - `pinnedSessionIds` 为 registry-global、最近置顶优先的权威数组。
   - `archivedSessionIds` 为完整归档集合。
   - `state: idle | loading | error`、`phase: pending | ready` 暴露基线/重连状态。
2. Host `ClientSessions` 维护 `SessionListState { ids, byId, phase }`：
   - `ids` 是 Host 目录成员；`byId` 还包含已保留子智能体的回退行。
   - 会话列表增删与 `api-session/status`、`api-session/activity` 事件更新摘要。
3. `UiSessionStatus` 汇总列表 running 回退、状态事件、pending interactions、阅读记录，生成 `Map<SessionId, SessionStatus>`。
4. 原生选中会话由 `sessions.list.byId` 中 `retainedBy.mainView > 0` 的行表达；子智能体/侧边会话沿 `parentId` 回溯到原生侧栏行。全局 `panelInfo.activePanelId !== null` 时原生行不显示会话选中态。
5. 原生图钉路径：`PinSessionRowButton` → `uiWorkspace.pinSession/unpinSession` → `workspaces.pinSession/unpinSession` → 更新完整 `pinnedSessionIds`；`pinSession` 还同步原生浏览器视图顺序。
6. 原生打开路径：`uiWorkspace.openSession(id)` 同步 `sessions.retain(..., 'mainView')`、写入选择并 `layout.selectPanel(null)` 显示 Conversation；异步历史打开失败不回传。
7. 连接路径：`ctx.connection.state/generation` 发布连接生命周期；新 generation 建立时 Session Controller 自动重拉列表，Workspace stream 通过 `loading → idle` 重建投影。

### 2.4 已确认影响范围

- 直接影响：全部为工作区新增文件（工程配置、适配层、纯模型、UI、偏好、诊断、测试、交付文档）；无既有业务源码可改。
- 关联检查：宿主侧栏布局/滚动、原生行状态与 pin 顺序、Workspace follow 状态、Session Controller 重连基线、渲染器 slot 错误边界、第三方侧栏皮肤 DOM。
- 明确不触碰：宿主包源码、`sidebar.workspaces` 原生占用者、原生会话行/搜索/拖拽/归档/设置、Host 持久化数据、第三方插件配置。
- 工程形态：外部插件由 `dsh.bundle.patch` + `dsh.client` 声明；浏览器 bundle 必须通过 `window.__ModuleLoader__.load({ id, factory })` 注册。官方包构建时的 CSS Modules 元数据由宿主内部构建链生成，外部工程无已核实的公开构建预设，因此样式采用受控前缀的 `<style>` 注入（V1.1 允许的目标版支持的样式隔离方式），随插件生命周期移除。

### 2.5 宿主契约与实施书差异

- 置顶：0.3.0 已有权威全局 `pinnedSessionIds`，直接复用其顺序，不执行 V1.1 的标题+ID 回退排序。
- 导航：`openSession` 为同步 `void`，只能捕获同步失败；异步历史打开错误由宿主 Conversation 处理。
- 运行起点：0.3.0 `SessionStatus` 不提供运行开始时间，必须使用当前连接代内观察到的进入时间（仅内存），首次 baseline 无时间按稳定 ID 回退。
- 身份/偏好隔离：客户端公开 API 不提供稳定 Profile/principal 标识，偏好仅按浏览器 origin/本地用户（localStorage 天然作用域）隔离；同 origin 多 Profile 无法从公开 API 区分，文档中声明限制。
- 原生标题：原生行对无标题会话显示本地化「未命名 / Untitled」，不采用可能含 `cwd` basename 的 `SessionSummary.displayTitle`。
- `origin: 'side'`：原生 `sessionVisible` 同时排除子智能体和侧边会话；本插件按“普通会话”语义一并排除，验收中明确记录。
- 命令参数均为 `sessionId`，置顶为全局集合，因此插件不需要保留任何工作区映射。
- React 运行时：0.3.0-rc.3 宿主实际提供 React/ReactDOM 19.3.1（不是旧社区示例常见的 React 18）；开发依赖与类型必须与该版本对齐，运行时不得自带副本。
- 连接域身份：公开客户端只暴露 `connection.generation.id/host.home` 与 `host.isLoopback`，没有稳定 Host/Profile/principal 标识。可用内存中的 `origin + host.home` 指纹识别明显的域变化并立即清空旧数据；同 origin、同 home 的 Profile/身份热切换无法从公开 API 区分，严格隔离依赖宿主页面重载，须在 `docs/host-contract.md` 和验收限制中明确记录。
- 会话列表错误可见性：公开 `SessionListState` 只有 `ids/byId/phase`，不包含底层 `state/error`，且 `sessions.refresh()` 在 `session.list` 拉取失败时仍 resolve；插件无法仅凭公开 API 判断重连拉取是否静默失败。计划采用 best-effort 就绪判定，并把该场景列为真实宿主验收的 API blocker/限制，不访问私有字段或另发竞争请求。

## 3. Implementation Steps

### Step 1: Gate 0、可加载工程骨架与构建契约

#### Target

- 新建：`docs/host-contract.md`、`package.json`、`pnpm-lock.yaml`、`tsconfig.json`、`tsconfig.build.json`、`tsdown.config.ts`、`cordis.patch.yml`、`src/index.ts`、`src/client.ts`（最小可构建入口）、`src/diagnostics.ts`。
- 检查/安装的开发依赖：DSH 客户端包 `0.3.0-rc.3`（按真实发布版本锁定）、React/ReactDOM `19.3.1`（与 `@deepseek-ai/dsh-client-ui-react@0.3.0-rc.3` 对齐）、Cordis `~4.2.1`、TypeScript、tsdown、oxlint、jsdom、Playwright。

#### Current Behavior

- 工作区仅有 V1.0/V1.1 实施书，无 `package.json`、构建配置、插件入口或可安装包。
- 目标宿主实际为 `0.3.0-rc.3`；本地 0.2.2 源码不是目标契约。

#### Change

1. 在 `docs/host-contract.md` 固化 Gate 0 证据：目标版本/commit（若无 commit 则如实记录）、源包路径、`ISessions.list`/`IWorkspaces.list`/`SessionStatus`/`UiWorkspace`/`ConnectionHandle` 的真实签名、`@deepseek-ai/dsh-client-ui-react` 的共享模块 id 与版本、`shell.overlay` 与 sidebar DOM 锚点、`scroll-handoff` 行为、目标版本的官方插件安装命令/帮助、当前 Profile 第三方插件风险、2.5 中所有契约差异。
2. 创建 `package.json`：
   - `"name": "dsh-session-hub"`、`"version": "0.1.0"`、`"type": "module"`、`"main": "lib/index.js"`。
   - `"exports": { ".": "./lib/index.js", "./client": "./lib/client.js", "./package.json": "./package.json" }`。
   - `"engines": { "node": ">=20", "dsh": "0.3.0-rc.3" }`。
   - `"dsh": { "bundle": { "patch": "./cordis.patch.yml" }, "client": { "platform": "web", "inject": ["@deepseek-ai/dsh-api-session-controller", "@deepseek-ai/dsh-api-workspace-controller", "@deepseek-ai/dsh-client-locale", "@deepseek-ai/dsh-client-ui-layout", "@deepseek-ai/dsh-client-ui-renderer", "@deepseek-ai/dsh-client-ui-session", "@deepseek-ai/dsh-client-ui-sidebar", "@deepseek-ai/dsh-client-ui-workspace"] } }`。`ui-session-status` 保持可选，不放进硬依赖。
   - 脚本：`build`（先 `tsc -p tsconfig.build.json` 再依次构建 host/client）、`build:host`（`tsc -p tsconfig.build.json && tsdown --env.DSH_BUILD_FACE host`）、`build:client`（`tsc -p tsconfig.build.json && tsdown --env.DSH_BUILD_FACE client`）、`typecheck`、`lint`、`test:unit`、`test:integration`、`test`、`test:e2e`、`pack:check`。
   - `devDependencies` 精确锁定宿主包 `0.3.0-rc.3`，React/ReactDOM `19.3.1` 与匹配的 `@types/react`/`@types/react-dom` 19.x；运行时只依赖宿主共享模块，无 bundle 内重复 React。`@tanstack/react-virtual@3.14.10` 已确认由宿主共享表提供，但只有 PERF-01 失败并按 Plan Adjustment 引入虚拟化时才加入依赖。
3. 创建两套 TypeScript 配置（沿用已工作的 0.3 插件两段式构建）：
   - `tsconfig.json`：ES2024、`strict: true`、`jsx: "react-jsx"`、`moduleResolution: "Bundler"`、`noEmit: true`、`allowImportingTsExtensions: true`、`lib: ["ES2024", "DOM", "DOM.Iterable"]`，包含 `src`、`tests`，供 `pnpm typecheck`。
   - `tsconfig.build.json`：继承上述编译选项但关闭 `noEmit`，`rootDir: "src"`、`outDir: "lib/types"`、`rewriteRelativeImportExtensions: true`、`sourceMap: true`、`declaration: false`，仅包含 `src/**/*.ts`、`src/**/*.tsx`，为 tsdown 产出可打包 JS。
4. 创建 `tsdown.config.ts`：
   - 共享外置模块清单：`react`、`react/jsx-runtime`、`react-dom`、`@deepseek-ai/cordis`、`@deepseek-ai/dsh-client-store`、`@deepseek-ai/dsh-client-ui-primitives/client`、`@deepseek-ai/dsh-client-ui-slots/client`。
   - `DSH_BUILD_FACE=host`：入口 `lib/types/index.js`，输出 `lib/index.js`，ESM/Node。
   - `DSH_BUILD_FACE=client`：入口 `lib/types/client.js`，输出 `lib/client.js`，CJS/Browser，`noExternal` 打包所有非共享模块，使用包装：
     - banner：`window.__ModuleLoader__.load({ id: "dsh-session-hub", factory: (require) => {`
     - intro：`var module = { exports: {} }; var exports = module.exports;`
     - footer：`return module.exports; } });`
   - 不启用未验证的 CSS Modules 构建；样式由 `src/styles.ts` 运行时注入。
5. 创建 `cordis.patch.yml`：
   - 仅包含 `- insert: [{ id: dsh-session-hub, name: dsh-session-hub }]`，由宿主插件管理安装/卸载，不写用户配置路径。
6. 创建最小 `src/index.ts`：仅 `export function apply(): void {}`，无 Host 业务状态。
7. 创建最小 `src/client.ts`：声明真实所需服务 `inject = ['slots', 'sessions', 'workspaces', 'uiWorkspace', 'uiSession', 'layout', 'connection', 'locale']`，导出空 `apply(ctx)` 骨架，供本步构建验证；后续步骤在范围内逐步填充。
8. 创建 `src/diagnostics.ts`：实现 `DiagnosticCode`、`DiagnosticReporter`、`createDiagnosticReporter(sink?)`；至少包含 `ANCHOR_MISSING`、`ANCHOR_AMBIGUOUS`、`ANCHOR_LAYOUT_INVALID`、`STATUS_UNAVAILABLE`、`WORKSPACE_UNAVAILABLE`、`REFRESH_FAILED`、`PIN_FAILED`、`NAV_FAILED`、`HOST_UNSUPPORTED`。仅输出 `[dsh-session-hub@0.1.0] <CODE>`，按失败片段去重，支持 `reset(code)`，禁止记录 ID/标题/路径/原始错误。

#### Reason

- 0.3.0 的插件注册、包字段、模块加载格式和共享模块表与普通 npm 库不同；先固定可加载骨架和 Gate 0 证据，避免后续围绕错误 API 实现。

#### Risk

- `0.3.0-rc.3` 包在 npm 的可用性需先 `pnpm view` 核实；不可用时不降级猜测 API，记录 blocker 并改用目标源码的隔离测试环境。
- 共享模块外置路径写错会导致运行时缺少 React/primitive 或加载失败；以官方 bundle 的 `require(...)` 形状为基准核对构建产物。

#### Verification

- [ ] `pnpm view @deepseek-ai/dsh-client-ui-sidebar@0.3.0-rc.3 version`、`pnpm view @deepseek-ai/dsh-client-ui-react@0.3.0-rc.3 version` 输出版本；`pnpm install` 生成锁文件。
- [ ] `pnpm typecheck` 通过。
- [ ] `pnpm build` 成功生成 `lib/index.js`、`lib/client.js`。
- [ ] 检查 `lib/client.js` 以 `window.__ModuleLoader__.load({ id: "dsh-session-hub", factory: ...` 开头，外部 `require` 仅包含宿主共享模块（React/ReactDOM 19.3.1、primitive/slots 等），无内联 React 副本。
- [ ] `pnpm pack --dry-run` 包含 `package.json`、`cordis.patch.yml`、`lib/index.js`、`lib/client.js`。

### Step 2: 纯会话模型、资格判定、运行观察与排序

#### Target

- 新建：`src/model/types.ts`、`src/model/selectors.ts`、`src/model/activity-mapping.ts`、`src/model/session-hub-model.ts`。
- 测试：`tests/unit/selectors.test.ts`、`tests/unit/activity-mapping.test.ts`、`tests/unit/session-hub-model.test.ts`。

#### Current Behavior

- 无插件模型。
- 宿主原生资格/排序语义位于 `ui-workspace/tree.ts` 与 `Rows.tsx`；插件不能运行时导入这些内部组件/模块，只能按已确认语义独立实现。

#### Change

1. 定义仅会话级类型（禁止工作区/项目/路径字段）：
   - `SessionKey = string`、`TabKey = 'running' | 'pinned'`、`Activity = 'active' | 'waiting' | 'inactive' | 'unknown'`、`Readiness = 'loading' | 'ready' | 'stale' | 'error'`（依赖级不可用由 `statusAvailable`/`pinnedAvailable` 单独表达）。
   - `HubSession { id, title, activity, pendingKind?, activityObservedAt?, pinned, archived, accessible, navigable, internal, unread, failed }`；`title` 仅为持久化标题 trim 结果，空串由 UI 本地化。
   - `HubSnapshot { generation, readiness, sessions, nativePinOrder?, activeSessionId, statusAvailable, pinnedAvailable, writeBlocked, pendingPinIds }`。
   - `HubView { running, pinned, runningAvailable, pinnedAvailable, activeSessionId }`。
   - 界面层使用扁平数组 `running: SessionRow[]` / `pinned: SessionRow[]`（`SessionRow` 为 `HubSession` 的展示类型别名），禁止出现 `WorkspaceGroup[]`、`ProjectNode[]` 或任何树形/项目级结构。
   - 显式约束：类型中不得出现 `workspaceId/workspaceLabel/projectName/projectId/workspacePath/cwd/workspaceGroups`。
2. 实现 `selectEligible(sessions)`：
   - 条件：`accessible && navigable && !internal && !archived`。
   - 映射约定：`internal = origin === 'subagent'`；`navigable = !blank && origin !== 'subagent' && origin !== 'side'`；`accessible = true` 仅对来自 Host `sessions.list.ids` 且有 `byId` 摘要的行成立；`migration-required` 不额外过滤（宿主仍可打开/迁移）。
   - 不读取标题前缀、工作区归属、`cwd` 或 `displayTitle`；不主动清理未知置顶 ID。
3. 实现 `selectRunning(eligible)`：
   - 成员：`activity === 'active' || activity === 'waiting'`。
   - 按 `activityObservedAt` 降序；无时间戳的 baseline 行排在有时间戳行之后并按 ID 升序；时间戳相同按 ID 升序。
   - 不使用 `updatedAt`、token 流、标题或任意伪造时间参与排序。
4. 实现 `selectPinned(eligible, nativePinOrder)`：
   - 若提供 `nativePinOrder`：按该数组顺序遍历，跳过不合格/重复 ID，不按工作区/标题重排。
   - 若缺失（当前 0.3.0 正常不会发生）：对合格 pinned 行按原始 `title`（空串优先按空）再按 `id` 的确定性升序回退。
5. 实现 `selectHubView(snapshot)`：由同一快照派生 `running`/`pinned` 和可用性标志，计数由数组长度得出；两 Tab 独立、允许重叠、同 Tab 内按 ID 唯一。
6. 实现 `activity-mapping.ts`：
   - `mapActivity({ statusAvailable, statusRunning, pendingInteraction })`：状态服务缺失 → `unknown`；有待交互 → `waiting` + `pendingKind = interaction.kind`；`running === true` → `active`；`running === false` → `inactive`；`undefined` → `unknown`。禁止把未知判为 idle/running。
   - `createActivityObservation(generation)` 与 `advanceActivityObservation(prev, { generation, runningIds, baselineReady, now })`：
     - 新 generation 清空 `runningIds`/`observedAt`/`baselineSettled`。
     - 首次 `baselineReady` 只记录 baseline 的 running 集合，不写观察时间（保持 ID 回退）。
     - baseline 稳定后，仅对新进入 running 的 ID 写入 `now`；持续运行保留原时间；退出运行删除记录，再次进入重新计时；未 ready 时保持不变。
7. 实现 `session-hub-model.ts`：纯函数 `buildHubSnapshot(input)` 由 Host 投影构造上述快照；`nativePinOrder` → HubSession `pinned` 标记与顺序来源分离，确保不引入工作区字段。
8. 测试先行：先写上述单元测试断言，再实现纯函数直至通过。

#### Reason

- 业务真值表、稳定性排序、无项目泄漏和未知状态处理必须在纯函数层锁死，避免散落在 UI 中；也为 V1.1 的 RUN/PIN/NAV/UI 验收提供确定性基础。

#### Risk

- `origin: 'side'` 被排除是依据 0.3.0 原生行为和“普通会话”语义；需在验收记录中明确。
- 运行观察时间仅存在于当前连接代内存中；页面刷新后 baseline 行只能按 ID 回退，这是宿主不提供开始时间的明确限制。

#### Verification

- [ ] `pnpm test:unit tests/unit/selectors.test.ts tests/unit/activity-mapping.test.ts tests/unit/session-hub-model.test.ts` 通过。
- [ ] 测试覆盖：活动/等待/空闲/未知、子智能体/侧边/空白/归档过滤、同标题保留、未解析置顶跳过、重叠与计数、全局 pin 顺序、baseline 无时间回退、持续运行不因 `updatedAt`/标题变化重排、退出再进入重计时、generation 重置清空观察。
- [ ] 断言输出对象键集合不含任何 workspace/project/path/cwd 字段。

### Step 3: HostAdapter、单订阅投影、原生命令与代际竞态

#### Target

- 新建：`src/adapters/host-adapter.ts`。
- 测试：`tests/helpers/fake-host.ts`、`tests/integration/host-adapter.test.ts`。

#### Current Behavior

- 无插件适配层；宿主服务各自拥有会话目录、工作区全局置顶/归档、状态表、连接代际与命令。
- `uiWorkspace.openSession(id)` 同步 `void`；`uiWorkspace.pinSession/unpinSession(id)` 返回 Promise，且 pin 会同步原生顺序 store。

#### Change

1. 定义可测试依赖接口：
   - `HostAdapterDeps { sessions: Pick<ISessions, 'list' | 'refresh'>; workspaces: Pick<IWorkspaces, 'list'>; connection: Pick<ConnectionHandle, 'state' | 'generation'>; commands: Pick<UiWorkspace, 'openSession' | 'pinSession' | 'unpinSession'>; now?: () => number; origin?: string; diagnostics?: DiagnosticReporter }`。
   - `createHostAdapter(deps): HubHostAdapter`，其中 `HubHostAdapter` 提供 `getSnapshot/subscribe/openSession/setPinned/attachStatusSource/dispose`；`attachStatusSource(source?)` 可重复调用并返回清理函数，用于可选状态服务出现/撤回。
   - `hostAdapterDepsFromContext(ctx): HostAdapterDeps`：从 `ctx.sessions/workspaces/connection/uiWorkspace` 组装；`origin` 取 `globalThis.location?.origin`（仅内存用于域指纹，不持久化/不日志）。可选状态服务不在主 `inject` 硬依赖中，由 `client.ts` 通过 `ctx.inject(['uiSession.sessionStatus'], scope => { const status = scope.get('uiSession.sessionStatus'); scope.effect(() => adapter.attachStatusSource(status), '...') })` 动态接线；嵌套注入只负责在服务出现/撤回时启停，`ctx.get` 已确认可免 inject 读取点号服务名，避免直接读取 `ctx.uiSession.sessionStatus` 时遗漏父服务 inject 的问题。
2. 单订阅源：
   - 只订阅 `sessions.list`、`workspaces.list`、`connection.state`、`connection.generation` 和通过 `attachStatusSource` 绑定的单个状态源；不为每行建立订阅，不建立任何定时器/轮询。
   - 源回调只更新原始缓存并调度一次微任务合并重算；命令前可同步重算读取最新状态。
   - `getSnapshot` 返回不可变缓存；仅当 generation/readiness/flags/activeSessionId/列表内容变化时更换引用；相同的 `HubSession` 字段复用原对象，同值快照不通知监听者。
3. 原始状态到模型：
   - 会话只从 `sessions.list.ids` 取且要求 `byId[id]` 存在；`accessible=true`；由原始 `blank/origin` 计算 `navigable/internal`，`archived` 由归档集计算，均按 Step 2 规则，`blank` 不作为最终 `HubSession` 字段；标题取 `summary.title?.trim() ?? ''`，绝不使用 `displayTitle`/`cwd`。
   - Workspace 只读 `pinnedSessionIds`、`archivedSessionIds`、`state`、`phase`（`error !== null` 仅用于判断依赖不可用，不记录原始错误）；忽略 `items` 中的名称/路径/成员。
   - `activeSessionId`：在 `sessions.list.byId` 中找 `retainedBy.mainView > 0`；若其 `origin` 为 `subagent/side`，沿 `parentId` 回溯到普通祖先；结果不在合格集合时返回 `null`。
   - 状态映射只消费 `SessionStatus.running/pendingInteraction/completionUnread/completionFailed`；状态服务缺失时 `statusAvailable=false`，pinned 仍可展示，running 不可用。
4. Readiness / stale / disconnect：
   - 初始（无历史可信数据且列表/工作区基线未齐）：`loading`，不宣称空。
   - 连接非 `connected`、或基线重建中但已有可信数据：`stale`；保留最后可信 `sessions`、pin/archived 集，不重算为完成；`writeBlocked=true`。
   - 连接 `connected` 且会话基线当前：`ready`（依赖级不可用由 `statusAvailable`/`pinnedAvailable` 单独表达）；会话基线不可用且无历史可信数据时按是否仍在加载返回 `loading` 或 `error`，不伪造空态；已有历史数据但连接/会话/工作区基线不当前时为 `stale`。
   - 依赖独立：Workspace `state==='error'` 使 `pinnedAvailable=false`（running 仍可用；`state==='loading'` 重连期间保留旧 pinned 行并走 `stale`）；Session 状态源缺失或撤回只使 `statusAvailable=false`（running 不可用，pinned 仍可用）；两类失败都不互相伪装成空。写入仅在连接、会话基线与 Workspace 基线均当前时允许。
   - 域切换与断线区分（在公开 API 可检测范围内）：
     - 仅在内存维护 `domainFingerprint = { origin, home: generation.host.home }`，绝不写入偏好或日志。
     - 新的非空 generation 到来且指纹与上次可信指纹不同：视为不同连接域，立即清空 `sessions`、pin/archived 投影、activeSessionId、观察时间、pending 与最后可信缓存，回到 `loading`，禁止旧域数据短暂展示。
     - 指纹相同：视为同一连接域重连，保留最后可信行并标 `stale`，直到新基线就绪；同时清空运行观察时间与旧 mutation 令牌。
     - 没有稳定 Profile/principal 标识时，同 origin + 同 home 的 Profile/身份热切换不可判定；该限制按 2.5 记录，不得改用私有 API 猜测。
   - 重连基线：`sessions.list.phase` 单调 ready，因此 generation 变化时为当前代调用一次 `sessions.refresh()`（Session Controller 已先订阅 generation 并触发自动重拉，`refresh()` 复用其单飞请求）；在 `connection.state==='connected'` 且请求 settle 后确认会话基线，期间若断线或再换代则丢弃该结果并保持 `stale`。Workspace 无 refresh API，依据新代 `state==='idle' && phase==='ready'`、`loading→idle` 或新快照确认；若基线在监听前已到达且状态已 idle，则在 session refresh settle 后接受当前 idle 快照，避免挂死。`sessions.refresh()` 的已知接口限制：`SessionListState` 不暴露列表 `state/error`，`refresh()` 在 `session.list` 拉取失败时仍会 resolve，插件无法用公开 API 区分「成功且空/同数据」与「静默拉取失败」；因此该路径只能作为 best-effort 基线确认，不读取私有 manager 字段、不额外发起竞争性 `session.list` RPC，并在 `docs/host-contract.md` 与验收中记录严格 SYNC-02 失败场景为宿主 API blocker。
   - 连接丢失时立即暂停写入并使正在进行 mutation 的回调失效；任何旧代完成/失败一律丢弃，不撤销已提交的原生操作。
   - 面板不创建周期 API 请求，不拉取会话历史或正文；除用户点击的 open/pin/unpin 外，只有 generation 变化时的一次 `sessions.refresh()` 单飞加入。
5. 命令：
   - `openSession(id): Promise<void>`：同步重算并重验会话仍在最新合格集合、未归档；不满足则 reject `HubCommandError('not-found'|'archived')`；不缓存工作区 ID，直接调用 `commands.openSession(id)`，由宿主在点击时按最新工作区归属/权限/cwd 打开，捕获同步异常转 `HubCommandError('failed')`；不调用新建/工作区打开；成功即返回（异步历史错误由宿主 Conversation 处理）。
   - `setPinned(id, desired): Promise<void>`：同步重算读取最新权威置顶值；desired 与现状相同则直接 resolve；`writeBlocked` reject `stale`；同一 ID 已有 pending reject `pending`；目标不再合格/已归档 reject；登记 pending 令牌（含 generation），调用 `commands.pinSession(id)` 或 `unpinSession(id)`；不从 UI 乐观改 `pinned`、不写 localStorage、不直接改 store；完成后仅当令牌/代际仍有效才移除 pending 并重算；失败转 `HubCommandError('failed')`，不自动重试；旧代回调一律丢弃。
   - 定义 `HubCommandError` 与无敏感细节的错误码 `stale | pending | not-found | archived | failed`（权限由 `useSessionAccess` 隐藏入口、Host 最终强制；Host 拒绝统一归为 `failed`，不解析原始错误文本）。
6. 销毁：幂等取消所有订阅、使所有进行中令牌失效、清空微任务/状态；不撤销已提交的宿主写操作。
7. 测试先行：用 `fake-host.ts` 实现可控 observables 与命令 spy，先写失败断言再实现。

#### Reason

- 所有宿主差异和竞态集中在一个适配层，UI/模型只消费稳定抽象；使用 `uiWorkspace` 原生命令保证与原生行/顺序存储一致；单订阅和不可变快照避免高频重渲染。

#### Risk

- 新 generation 的 Workspace 基线缺少显式 generation 字段，需用 `state/phase` 与更新事件近似确认；不可靠时保持 stale 而不是误报 ready。
- `sessions.refresh()` 必须只做单飞加入，不得在 UI 中周期轮询；若重连时宿主已发起刷新，应复用同一请求。
- `SessionListState` 不暴露错误，静默拉取失败无法与成功空/同数据区分；无法在不使用私有 API/额外竞争 RPC 的前提下对 SYNC-02 的该失败分支作强保证，验收必须如实标记限制/`BLOCKED`。
- `openSession` 无异步失败回传；`setPinned` 超时/断线后宿主仍可能提交，插件只能丢弃旧回调并以新基线为准。

#### Verification

- [ ] `pnpm test:integration tests/integration/host-adapter.test.ts` 通过。
- [ ] 覆盖：初始 loading→ready；pin/unpin/archive/unarchive/rename/add/remove/status/pending 增量；全局 pin 顺序；状态服务 attach/detach 与缺失；`mainView` 为普通/子代理/侧边时的 activeSessionId；断线保留旧列表+stale+writeBlocked；同域重连清观察时间/pending 并由新基线重建；不同域指纹立即清空旧数据；Workspace 终止错误只禁用 pinned；旧代完成/失败不污染；同 ID 并发只调用一次命令；权限/失败不乐观改状态；无有效变化时不发通知；无周期请求/无历史读取；dispose 后零订阅/零通知；模拟 `refresh()` 失败仍 resolve 时记录为已知不可判定限制，不伪造 error 诊断。
- [ ] 验证所有命令均调用 `commands.pinSession/unpinSession/openSession`，无直接 store/localStorage 写 pin。

### Step 4: 最小 UI 偏好存储

#### Target

- 新建：`src/preferences.ts`。
- 测试：`tests/unit/preferences.test.ts`。

#### Current Behavior

- 无插件偏好。0.3.0 客户端没有暴露稳定 Profile 标识的通用 preference 服务；浏览器 localStorage 天然按 origin/本地用户隔离。

#### Change

1. 定义 `PreferenceState = { schemaVersion: 1; activeTab: TabKey }`、`PreferenceStore extends HostObservable<PreferenceState> { setActiveTab(tab: TabKey): void }`。
2. `createPreferenceStore(env?)`：默认在浏览器中使用 `globalThis.localStorage`，测试可注入 storage/origin；固定插件命名空间 key `dsh.session-hub.preferences.v1`，以浏览器 origin/local user 作为隔离域。
3. 读取：try/catch；仅接受 `schemaVersion === 1` 且 `activeTab` 为 `running|pinned` 的对象；其余（损坏 JSON、缺字段、非法值、非对象）回退 `running`。
4. 写入：只序列化 `{ schemaVersion: 1, activeTab }`；写入失败不抛出，保留内存状态；不包含任何其他字段。
5. `setActiveTab`：枚举校验；相同值不发通知；更新内存并尝试持久化；通知订阅者。
6. 当 origin 不存在/为 `"null"` 或 storage 不可用时，仅内存运行；不在 key 或 value 中写入 Profile、路径、会话或其他身份信息。

#### Reason

- 满足首次默认「运行中」、后续恢复上次 Tab 与最小存储隐私要求；在宿主不提供 Profile 标识时采用合规的最大隔离和明确降级。

#### Risk

- 同一 origin 多 Profile 可能共享 activeTab；这是宿主 API 限制，必须在 `docs/host-contract.md` 与验收限制中说明。
- 不得因为持久化失败阻塞插件。

#### Verification

- [ ] `pnpm test:unit tests/unit/preferences.test.ts` 通过。
- [ ] 覆盖默认 running、合法读写往返、损坏 JSON、schema/枚举非法、storage getItem/setItem 抛错、storage 不可用、origin `"null"` 回退内存、通知次数、序列化结果仅含两个字段。

### Step 5: Plan B 挂载适配器与 `shell.overlay` Portal 生命周期

#### Target

- 新建：`src/adapters/mount-adapter.ts`、`src/components/SessionHubMount.tsx`。
- 测试：`tests/integration/mount-adapter.test.ts`。

#### Current Behavior

- 宿主无官方 slot 位于「更多」与工作区区域之间；直接 shadow `sidebar.workspaces` 会替换原生 `WorkspaceBrowser`。
- 渲染器提供 `[data-slot="sidebar.workspaces"]`（`display: contents`）与 `[data-sidebar-scrollport]`（仅展开态）；`SidebarRoot` 在 `.regionArea` 中渲染该槽。

#### Change

1. 实现 `MountAdapter` 类：
   - 选项：`doc: Document`、`onTargetChange(host: HTMLElement | null)`、`onDiagnostic(code)`、`subscribeSlotChanges(listener)`。
   - `start()`：安装事件/观察器并立即 `reconcile()`；`dispose()`：幂等移除自身节点、观察器、window resize 监听、微任务调度和槽订阅。
2. `reconcile()` 规则：
   - 先查询 `doc.querySelectorAll('[data-sidebar-scrollport]')`（仅展开态存在）：
     - 0 个 → 视为正常折叠/关闭抽屉，卸载当前目标且不报诊断。
     - >1 个 → 卸载，`ANCHOR_AMBIGUOUS` 单次诊断。
     - 1 个 → 在该 `scrollport` 内查询 `[data-slot="sidebar.workspaces"]`：
       - 0 个 → 卸载，`ANCHOR_MISSING` 单次诊断。
       - >1 个 → 卸载，`ANCHOR_AMBIGUOUS` 单次诊断。
       - 1 个 → 继续校验。
   - 要求 `outlet.closest('[data-slot="sidebar"]')` 存在、`outlet.parentElement` 存在且 `outlet.parentElement.parentElement === scrollport`；否则不挂载并报 `ANCHOR_LAYOUT_INVALID`。该链路来自已核实的 `SidebarRoot` 结构与 renderer 的 `display:contents` 锚点，不使用中文文本、`nth-child` 或未知类名。
   - 目标唯一时创建/复用一个 namespaced 宿主节点 `<div data-dsh-session-hub-host style="display: contents">`，插入到 `outlet.parentElement` 中紧邻 `outlet` 之前；若已挂载但位置变化则移动自身节点；绝不移动/删除宿主节点。
   - 成功时 `onTargetChange(host)`；卸载时先从 DOM 移除自身节点，再 `onTargetChange(null)`。
3. 监听与合并：
   - 优先使用 `subscribeSlotChanges`（接入 `ctx.slots.subscribe('sidebar', ...)` 与 `'sidebar.workspaces'`）重新发现。
   - 对当前定位到的 sidebar/scrollport 使用单个 `MutationObserver` 观察 `childList`、`subtree` 与属性 `data-sidebar-scrollport`、`data-slot`；忽略所有 target/added/removed 仅涉及自身 `host` 的变更，避免自触发循环。
   - 监听 `doc.defaultView` 的 `resize`；所有触发通过单个微任务合并，dispose 后不再执行。
   - 锚点/侧栏节点被替换或移除时重新查询；同一 sidebar 始终只有一个宿主节点。
4. 实现 `SessionHubMount`：
   - 注册于 `shell.overlay`，自身在 overlay 内返回 `null`（不拦截点击），在 `useLayoutEffect` 中创建/启动 `MountAdapter`，卸载时 dispose。
   - 在同一 effect 中注入/移除受控 `<style data-dsh-session-hub-style>`（样式见 Step 6）；严格模式重复 effect 后仍只有一个 style 节点。
   - 当 `onTargetChange(host)` 给出目标时，用 `react-dom` 的 `createPortal(<SessionHubPanel ... />, host)` 渲染；目标为 null 时不渲染 Portal。
   - 将 `shell.overlay` 提供的标准 props（`useSessionAccess`、`usePanelInfo`）、locale `t` 与注入的 adapter/preferences 原样传给 Portal 内面板。
   - 渲染异常由宿主 `SlotErrorBoundary` 隔离；不添加全局 error 监听，不吞掉原生交互。
5. 测试先行（jsdom）：
   - 构造最小 DOM，验证在 outlet 前插入唯一宿主节点、`display: contents`、`onTargetChange` 调用。
   - 覆盖缺失/重复/错误层级、折叠属性移除与恢复、侧栏重建/槽替换、自身变更不循环、dispose 清理、30 次 start/dispose 无残留。

#### Reason

- 这是 0.3.0-rc.3 中唯一不替换原生侧栏、又能精确定位在「更多」下方与「工作区」标题上方的公共组合方式；把 DOM 适配隔离在 `MountAdapter` 中便于验证安全降级与清理。

#### Risk

- `codex-style`/`claude-style` 会 shadow/Portal/改造侧栏 DOM，可能改变真实布局或使锚点消失/重复；按规则安全不挂载并诊断，必须真实组合测试。
- 向 React 管理的 `.regionArea` 插入兄弟节点可能被宿主更新移除；必须幂等重挂且忽略自身变更。
- `display: contents` 宿主节点不产生布局盒，但需在窄轨/抽屉/主题切换后重新校验。

#### Verification

- [ ] `pnpm test:integration tests/integration/mount-adapter.test.ts` 通过。
- [ ] 测试环境中断言宿主节点始终是 `outlet.previousSibling`，且多轮重建后始终只有一个 `[data-dsh-session-hub-host]`；正常折叠/无 scrollport 不产生缺失诊断，锚点缺失/多匹配/错误层级分别产生单次对应诊断。
- [ ] 完成 Step 6 后，在真实侧栏断言 `host.nextElementSibling` 是 `[data-slot="sidebar.workspaces"]`，位置在「更多」之后、工作区标题之前。

### Step 6: 双 Tab 面板、单行会话行、状态与样式

#### Target

- 新建：`src/components/SessionHubPanel.tsx`、`SessionTabs.tsx`、`SessionList.tsx`、`SessionRow.tsx`、`PanelState.tsx`、`src/locale.ts`、`src/styles.ts`。
- 修改：`src/client.ts`（把 adapter、preferences、locale 与 `shell.overlay` 注册连起来）。

#### Current Behavior

- 无插件 UI；原生行提供单行 32px 密度、StateDot 状态、pin hover 按钮与侧栏 token。
- `SessionStatus` 无开始时间；无标题会话原生显示本地化「未命名」；无工作区不显示额外归属。

#### Change

1. `src/locale.ts`：定义命名空间 `sessionHub` 与 `zh`/`en` 字典，至少覆盖：运行中、置顶、两空态、加载中、连接中断状态可能过期、运行状态不可用、置顶状态不可用、状态同步中、运行中/等待审批/计划待审/等待回答/等待操作/未读/失败/空闲、未命名、置顶/取消置顶、图钉失败、打开失败、面板与 Tab 的 accessible name。
2. `src/styles.ts`：
   - 导出 `STYLESHEET_TEXT`、`installStyles(doc)`（幂等，带 `data-dsh-session-hub-style`，若已存在则复用/不重复创建）与返回的清理函数。
   - 所有选择器以 `[data-dsh-session-hub-host]` / `.dsh-session-hub-*` 限定；不写 `body`、`html`、`*`、`:root` 或宿主类名的全局规则；不设全局 reset。
   - 使用宿主 token：`--dsh-sidebar-inline-padding`、`--dsh-sidebar-row-padding`、`--dsh-sidebar-label-gap`、`--dsh-sidebar-paint-inset`、`--dsw-radius-md`、`--dsw-radius-sm`、`--dsw-alias-interactive-bg-hover`、`--dsw-alias-label-primary/secondary/tertiary/caption`、`--dsw-focus-ring-width`、`--dsw-focus-ring-color`、`--dsw-alias-state-business-primary` 等。
   - 面板：`display:flex; flex-direction:column; flex:none; min-height:0; max-height:max(32px, 35cqh);` 列表 `flex: 0 1 auto; min-height:0; max-height:calc(4 * 32px); overflow-y:auto; overscroll-behavior:contain;`，Tab 栏 `flex:none`、高度 30px（符合 28–32px 建议），会话行 32px 单行、标题 ellipsis、右侧图钉 24px 热区；不添加卡片阴影、大标题、鲜艳色块或大面积边框。窄宽时 Tab 标签/计数允许 `min-width:0` 收缩但不得溢出。
   - `@media (hover:hover)` 下 pin 默认隐藏、行 hover/focus-within 显示；无 hover 设备常显；`:focus-visible` 使用宿主 focus ring；`@media (prefers-reduced-motion: reduce)` 去除过渡。
3. `SessionTabs.tsx`：
   - 始终渲染两个 `role="tab"` 按钮，`aria-selected`、`aria-controls`、`aria-labelledby`、roving `tabIndex`；`tablist` 带可访问名称。
   - 点击、Enter/Space、ArrowLeft/ArrowRight/Home/End 切换并移动焦点；不触发会话导航、pin、工作区展开。
   - 显示各自计数；加载中或依赖不可用时显示 `—`（不能显示假 0）；ready 后显示数组长度。
4. `SessionHubPanel.tsx`：
   - 读取 `adapter` 快照与 `preferences` 状态：`useSyncExternalStore(adapter.subscribe, adapter.getSnapshot)`、`useSyncExternalStore(preferences.subscribe, preferences.getSnapshot)`；通过 `selectHubView` 派生列表与计数（memo 化，避免无变化重建）。
   - `usePanelInfo(info => info.activePanelId === null)` 决定是否显示会话选中态；选中条件为 `conversationVisible && session.id === view.activeSessionId`，在打开按钮上设置 `aria-current="true"`（仅选中时）并与 CSS selected 样式同步。
   - 始终保留两 Tab；后台更新绝不自动切换 Tab；Tab 切换只更新 `preferences.setActiveTab`。
   - 状态优先级：加载中（无历史数据）→ 轻量加载文案；stale（有历史数据）→ 保留列表并显示 `role="status"`「连接中断，状态可能过期」，pin 操作禁用；`statusAvailable=false` → 运行中 Tab 显示不可用，pinned 仍可用；`pinnedAvailable=false` → 置顶 Tab 显示不可用；依赖可用且数组为空 → 对应空态。
   - 命令结果：catch `HubCommandError` 后保留列表，在面板内显示一行 `role="alert"` 的通用本地化错误文案（按错误码映射）；不显示原始宿主错误消息、不记录 ID/标题。
5. `SessionList.tsx`：
   - 只渲染当前 Tab 的列表；`tabpanel` 关联对应 tab；外层滚动容器带 ref。
   - `useLayoutEffect` 在滚动容器上安装原生 `wheel` 监听 `event.stopPropagation()`（`passive: true`），确保在宿主 `.scrollArea` 冒泡监听前阻断其接管；不调用 `preventDefault`，保留自身原生滚动；配合 CSS `overscroll-behavior: contain`。
   - 大列表按需渲染：只挂载当前激活 Tab 的合格行，不挂载未激活 Tab 或目录中其余会话；在 V1.1 要求的压力规模下每个 Tab 最多 100 行。若真实性能测试仍不达标，已确认宿主共享表提供 `@tanstack/react-virtual@3.14.10`，届时按 Plan Adjustment 引入经验证的虚拟化，不提前引入依赖或牺牲焦点/可访问性。
   - 若真实宿主/第三方插件环境下嵌套滚动无法可靠工作，按 V1.1 的同位置兼容布局改为“显示更多”渐进展开并保留高度上限；不修改宿主滚动处理器，并把最终采用方案记录到验收文档。
   - 行项使用 `session.id` 作为 React key；焦点恢复：记录最近获得焦点的会话 ID，当该行因后台更新被移除且焦点原本在面板内（activeElement 回落到 body/丢失）时，将焦点转到原位置的下一行，其次上一行，再其次当前激活 Tab；若用户点击后焦点已到主输入区/Conversation，绝不抢回。
6. `SessionRow.tsx`：
   - 单行：状态单元（固定 16px）→ 标题（`flex:1; min-width:0; ellipsis`）→ 右侧图钉区；用独立可聚焦 `<button>` 作为打开控件，图钉为兄弟 `<button>`，避免嵌套交互元素。
   - 显示标题：`session.title || t('session.untitled')`，以 React 文本渲染（禁止 `dangerouslySetInnerHTML`）；用已核实的 `Tooltip` primitive 包住打开按钮并设置 `onlyWhenClipped`，Tooltip 仅显示该完整标题，绝不拼工作区/项目/路径；同名会话不合并。
   - 状态：已核实的 `StateDot` 仅接受 `done | warning | ongoing | error | idle`，按原生主状态优先级映射——pending interaction 优先（approval → warning/等待审批；plan-review → warning/计划待审；question → warning/等待回答；未知 kind → warning/等待操作）→ `activity==='active'`（ongoing/运行中）→ `activity==='waiting'`（warning/等待操作）→ `failed`（error/失败）→ `unread`（done/未读）→ `activity==='unknown'` 且状态服务可用（idle 点 + “状态同步中”，不得标为“空闲”）→ `activity==='inactive'`（idle/空闲）。运行中/等待优先于未读提醒，保证置顶 Tab 中运行状态不被未读覆盖；状态同时提供视觉隐藏文本或 `aria-label`，不仅靠颜色。
   - 打开：点击、Enter/Space（原生 button 行为）调用 `adapter.openSession(id)`；不新建/复制/迁移。
   - 图钉：`useSessionAccess(id, pinned ? 'workspace/unpinSession' : 'workspace/pinSession')` 为 true 时才渲染可交互按钮；否则已置顶行仅显示静态图钉标识；`pendingPinIds.includes(id)` 或 `writeBlocked` 时禁用；悬停/聚焦显示，`aria-label` 与 `Tooltip` 使用本地化文案；点击 `stopPropagation()` 并调用 `adapter.setPinned(id, !pinned)`。
   - 不渲染删除、终止、归档等额外动作。
7. `PanelState.tsx`：统一渲染 loading/stale/unavailable/empty/error 轻量占位，保持 Tab 可见；空态仅显示一行文案；不增加卡片或大图标。
8. `client.ts` 接线：
   - 创建 `diagnostics`、`adapter`、`preferences`；在 `ctx.effect` 中委托 adapter.dispose 与 locale 注册清理。
   - 为可选状态服务建立不阻塞主插件的嵌套注入：`ctx.inject(['uiSession.sessionStatus'], scope => { const status = scope.get('uiSession.sessionStatus'); scope.effect(() => adapter.attachStatusSource(status), 'dsh-session-hub: optional status source') })`；服务缺席/撤回时运行 Tab 显示不可用，pinned 仍工作。不要直接读取 `scope.uiSession.sessionStatus` 而未注入父服务 `uiSession`。
   - 定义 `subscribeSidebarChanges(listener)` 订阅 `ctx.slots.subscribe('sidebar', ...)` 与 `'sidebar.workspaces'` 并返回合并清理函数。
   - 通过 `ctx.slots.inject('shell.overlay', () => ctx.slots.register({ name:'shell.overlay', id:'dsh-session-hub', locale: NS, inject: () => ({ adapter, preferences, subscribeSidebarChanges, diagnostics }) }, SessionHubMount))` 注册唯一入口。
   - 不在全局注册点击监听、不隐藏/移动宿主 DOM、不修改原生行或 slot 占用。
   - Portal 事件只对已处理的 pin 点击与自定义键盘手势执行 `stopPropagation`/`preventDefault`；不做 blanket document 级点击拦截，确保宿主下拉菜单仍能按原行为在外部点击时关闭，且不改变宿主 `.scrollArea` 的处理器。

#### Reason

- 直接实现 V1.1 的纯会话双 Tab、单行 UI、无障碍、状态真实性与宿主视觉一致性；通过原生命令保持双向同步；通过滚动隔离避免破坏 Sidebar 的 wheel handoff。

#### Risk

- `Tooltip.onlyWhenClipped` 与 `StateDot` 的 `done/warning/ongoing/error/idle` 已在 0.3.0-rc.3 源码核实；命令错误采用面板内 `role="alert"` 的通用文案，不依赖未核实的 Toast 参数。
- 面板插入 `.regionArea` 会占用原生工作区列表高度；必须验证 4 行上限、35% 上限、小高度、窄宽、折叠/展开和原生列表可达性。
- 第三方皮肤可能改变文本/行结构；只依赖公共宿主 DOM 锚点与传入 hosts，不读取皮肤私有选择器。

#### Verification

- [ ] `pnpm typecheck`、`pnpm lint`、`pnpm build` 通过。
- [ ] 构建产物中所有样式选择器带 `.dsh-session-hub-` 或 `[data-dsh-session-hub-host]` 前缀，无 `body/html/*/:root` 或原生类名覆盖。
- [ ] 代码审查确认无 `workspace`/`project`/`cwd` 展示字段进入组件 props 或 DOM 文本（标签 `aria` 仅会话标题/状态/操作）；无 `dangerouslySetInnerHTML`、无遥测/外网调用、无周期 API 请求或会话历史读取。
- [ ] Step 8 的真实 Web 验收覆盖本步全部交互与视觉矩阵。

### Step 7: 诊断、错误隔离、清理与集成加固

#### Target

- 修改/补齐：`src/client.ts`、`src/adapters/host-adapter.ts`、`src/adapters/mount-adapter.ts`、`src/components/SessionHubMount.tsx`、`src/components/SessionHubPanel.tsx`、`src/diagnostics.ts`。
- 测试：`tests/integration/lifecycle.test.ts`（可并入 `host-adapter`/`mount-adapter` 测试，但需独立断言清理）。

#### Current Behavior

- 各模块在 Step 1–6 独立实现；尚无统一清理与错误码验收，需验证跨模块接线不会残留订阅、观察器、定时器或节点。

#### Change

1. 诊断接线：`MountAdapter` 的锚点类诊断、HostAdapter 的连接/刷新异常（Promise reject、Workspace `state/error`、状态源撤回）与命令失败只通过 `DiagnosticReporter` 输出固定版本+错误码；同一失败片段只记录一次，恢复后重置；不输出会话 ID、标题、路径、错误原文或原始异常对象；不接入遥测，不发外部请求；不声称能诊断 `SessionListState` 未暴露的静默列表拉取错误。
2. 错误隔离：UI 渲染异常交给宿主 `SlotErrorBoundary`；面板内命令失败捕获为通用本地化文案；异步 effect 在卸载后不再 `setState`/focus；不注册全局未捕获异常或 `beforeunload`。
3. 清理顺序：
   - 插件卸载：slot disposer 移除入口 → `SessionHubMount` effect cleanup 移除 style、dispose MountAdapter（移除自身宿主节点、observer、resize、微任务）→ adapter.dispose（退订全部宿主源、令牌失效、清空缓存/通知）→ locale 与 slot 订阅释放。
   - 锚点丢失/多匹配时只卸载插件自身节点/Portal，原生侧栏不受影响；锚点恢复后重新挂载一次。
   - 连接代际变化/卸载后，旧 pin promise 的 resolve/reject 只被丢弃，不更新新代 UI、不尝试撤销已提交的宿主操作。
   - 状态服务撤回时 `attachStatusSource(undefined)` 立即清理旧状态订阅并令 `statusAvailable=false`，运行 Tab 降级为不可用，不保留过时运行结果；pinned 不受影响。
4. 集成验证：以真实模块契约串联 `client.apply` 所需依赖（fake context 或直接组合 deps），确认只有一个 `shell.overlay` 注册、一个 HostAdapter、一个 MountAdapter、一个 style 节点、一个 Panel。
5. 测试先行：先写生命周期断言，再修复清理。

#### Reason

- V1.1 明确要求错误隔离、无残留、隐私日志与旧代结果丢弃；这是长期运行/HMR/多次启停稳定性的最后一道防线。

#### Risk

- React 异步渲染/命令 Promise 在卸载后才 settle；必须全程以 disposed/令牌守卫。
- 宿主自身可能保留 slot 错误占位；插件不得清理非自己创建的节点。

#### Verification

- [ ] `pnpm test:integration tests/integration/lifecycle.test.ts` 通过。
- [ ] 30 次创建/销毁 HostAdapter、MountAdapter 与挂载 DOM 后，节点数、订阅数、观察器触发和微任务调度不增长。
- [ ] 测试 diagnostics 输出仅包含版本+错误码，不包含 synthetic session ID/title/path/error.message。
- [ ] 在断线/旧代 mutation 晚到/不同域指纹场景下，旧域数据不外泄、新代快照/UI 不被覆盖；状态服务撤回后 running 不可用；unmount 后无通知/无 setState 警告。
- [ ] 审计确认面板源码无 `setInterval`/轮询/历史订阅/`dangerouslySetInnerHTML`/遥测或外部网络调用。

### Step 8: 真实宿主验收、性能、文档与可安装包

#### Target

- 新建/完善：`tests/e2e/session-hub.spec.ts`、必要的 e2e 启动/fixture 脚本、`tests/e2e/perf.spec.ts`、`docs/acceptance.md`、`README.md`、`docs/host-contract.md`（补充实测结果）。
- 产物：可安装包（`pnpm pack` 生成的 `.tgz`）、构建产物、验收日志/截图引用。

#### Current Behavior

- 尚无真实宿主安装与交互证据；此前所有结论均来自源码契约调查或纯函数/伪 Host 测试。

#### Change

1. 测试环境：使用临时隔离的 `DSH_HOME`/测试 Profile 与匹配的 `0.3.0-rc.3` 运行端；绝不使用用户生产 Profile 或真实任务。先备份测试配置，安装本地构建的 `dsh-session-hub` 包。
2. 合成数据：准备含多工作区、多会话、同名会话、无工作区普通会话、自动化普通会话、子智能体会话、归档/删除/恢复、100 工作区/1000 会话/100 运行中/100 置顶的压力数据；测试操作只作用于测试 Profile。
3. Playwright Web 验收：
   - 主流程：UI-01 位置唯一性（更多下方/工作区标题上方）、UI-02 双 Tab 切换与计数、UI-03 双空态、UI-04/05 窄宽/长标题/重名/主题/键盘、UI-06 大量会话滚动不破坏原生滚动、UI-07/08/09 纯会话平铺与全局排序；RUN-01/02 跨工作区运行收录；PIN-01..05 原生置顶/取消置顶双向同步、重叠与持久化；NAV-01/02 按 ID 打开、改名/移动；SYNC-01 冷启动 baseline；COMP-01/02 折叠/HMR/重建与降级。
   - 关联流程：原生搜索/筛选/拖拽/归档/设置/新会话无回归；原生行与插件行状态一致；滚轮/触控板、面板滚动边界与原生滚动互不侵占。
   - 边界与故障：同名会话、无工作区、无标题、长标题、窄宽/小高度、折叠/抽屉、hoverless/keyboard、焦点移除恢复；状态服务缺失、锚点缺失/多匹配、断线 stale/写禁用、重连重建、权限拒绝、超时/并发/乱序 pin、复制式多实例检测。
   - 共存：在测试 Profile 分别启用/关闭当前 Profile 对应的 `@anthony/dsh-codex-style`、`dsh-claude-style`、`dsh-claude-style-lite`、`dsh-plugin-archived-sessions`、`dsh-shell-selector`、`dsh-perf-freeze` 组合，验证面板位置/可见性或安全不挂载，以及第三方配置不被修改。
   - 生命周期：禁用/启用、升级/回滚、页面刷新、HMR、侧栏重建、多窗口同步，确认无重复面板、无残留监听/节点、原生数据不变。
4. 性能验收（PERF-01）：在 100 工作区/1000 会话/100 运行中/100 置顶压力数据上记录宿主版本、硬件、P95 快照→UI ≤ 200ms、Tab 切换 P95 ≤ 100ms；确认面板自身无周期 API 请求、不拉取会话历史；连续 30 次启停/折叠无累积；记录真实基线与瓶颈（若未达标，不得伪报数据）。
5. Desktop：在真实 Desktop 运行端至少验证挂载位置、折叠/抽屉、主题、滚轮、HMR 与卸载；若当前环境缺少官方支持的 Desktop 测试接口，则将对应项如实标 `BLOCKED` 并保留原因与已完成证据。
6. 文档与打包：
   - `docs/acceptance.md`：按 V1.1 验收矩阵逐项记录 PASS/FAIL/BLOCKED、测试日志/截图路径、宿主版本/commit、隔离 Profile 操作过程；截图覆盖安装前后、深浅主题、窄窗/小高度、断线 stale、锚点降级、与当前第三方侧栏插件共存以及原生工作区拖拽/搜索/折叠回归验证。
   - `README.md`：安装、升级、禁用/卸载、回滚、已知限制（Profile 偏好作用域、openSession 异步错误、Desktop 未测项）。
   - `docs/host-contract.md`：补充实际安装与运行验证结果，明确 0.2.2/0.3.0 差异和当前第三方插件兼容矩阵。
   - `pnpm build`、`pnpm pack` 产出可安装包；在测试 Profile 执行安装→验证→卸载/回滚。
7. 对失败项先修复并重跑相应测试；修复涉及范围扩大时按 Plan Adjustment 暂停并请求确认。

#### Reason

- V1.1 的完成标准是真实宿主可安装、可操作、可回滚且验收证据完整；纯 mock 或构建成功不能替代真实宿主验证。

#### Risk

- 第三方皮肤直接改造侧栏 DOM，可能与锚点/视觉位置冲突；无法满足时按规范安全不挂载并记录，而不是强改宿主/slot。
- Desktop 自动化可能受环境限制；必须如实记录 `BLOCKED`。
- 压力测试环境性能受机器影响；需记录基线而非伪造达标。

#### Verification

- [ ] `pnpm build`、`pnpm pack` 成功；包可在隔离测试 Profile 安装、启动、卸载。
- [ ] `pnpm test:e2e` 主流程/关联/边界/共存/生命周期用例通过或按规则记录 `BLOCKED`。
- [ ] `docs/acceptance.md` 对 V1.1 验收矩阵每项有 PASS/FAIL/BLOCKED 及证据，未执行项不得填 PASS。
- [ ] 性能报告记录实测数据；连续 30 次生命周期测试无节点/订阅/观察器累积。
- [ ] 测试 Profile 卸载/回滚后原生会话、置顶、归档与工作区配置保持不变。

## 4. Changed Files Tracking

> Coding 完成后按实际创建/修改结果更新（由交付前最终变更清单生成；生成物与验收证据一并列出）。

| File | Action | Reason |
| ---- | ------ | ------ |
| `docs/plans/2026-12-21-dsh-session-hub-implementation-plan.md` | Modify | Coding 完成后更新 Changed Files Tracking 与执行记录 |
| `docs/host-contract.md` | Add | Gate 0 真实宿主版本、API、DOM 锚点、限制与兼容证据 |
| `docs/acceptance.md` | Add | V1.1 验收矩阵结果、证据、已知 BLOCKED 项 |
| `README.md` | Add | 插件说明、安装/升级/卸载/回滚与已知限制 |
| `package.json` | Add | 包标识、exports、dsh.client/bundle 声明、脚本与锁定开发依赖 |
| `pnpm-lock.yaml` | Add | 锁定构建/测试依赖 |
| `tsconfig.json` | Add | TypeScript 严格类型检查配置 |
| `tsconfig.build.json` | Add | 两段式构建的 TS→JS 产出配置（`lib/types`） |
| `tsdown.config.ts` | Add | Host ESM 与 Client `__ModuleLoader__` CJS 构建 |
| `playwright.config.ts` | Add | 真实宿主 E2E 测试目录、超时与视口配置 |
| `cordis.patch.yml` | Add | 将插件注册到目标 Profile 的 bundle patch |
| `src/index.ts` | Add | 最小 Host 入口 |
| `src/client.ts` | Add | Client `inject/apply`、slot/locale/adapter 接线 |
| `src/diagnostics.ts` | Add | 版本+错误码去重诊断，无敏感信息 |
| `src/preferences.ts` | Add | 仅持久化 `{schemaVersion:1, activeTab}`，失败回退内存 |
| `src/locale.ts` | Add | zh/en 文案与命名空间 |
| `src/styles.ts` | Add | 前缀限定样式文本与受控 style 生命周期 |
| `src/adapters/host-adapter.ts` | Add | 唯一宿主订阅/命令/代际与 stale 适配层 |
| `src/adapters/mount-adapter.ts` | Add | `[data-slot]` 锚点发现、宿主节点、观察器、折叠生命周期 |
| `src/model/types.ts` | Add | 纯会话类型，禁止工作区/项目/路径字段 |
| `src/model/selectors.ts` | Add | 资格、运行/置顶选择、计数与 view 派生 |
| `src/model/activity-mapping.ts` | Add | 运行/等待/未知映射、代际观察时间与稳定排序 |
| `src/model/session-hub-model.ts` | Add | 原始 Host 投影到 HubSnapshot 的纯函数 |
| `src/components/SessionHubMount.tsx` | Add | `shell.overlay` 无内容挂载器、Portal 与样式生命周期 |
| `src/components/SessionHubPanel.tsx` | Add | 双 Tab、状态、偏好、选中和命令交互容器 |
| `src/components/SessionTabs.tsx` | Add | tablist 语义、计数与键盘切换 |
| `src/components/SessionList.tsx` | Add | 活动列表、滚动隔离、焦点恢复 |
| `src/components/SessionRow.tsx` | Add | 单行会话、状态、标题 Tooltip、图钉按钮 |
| `src/components/PanelState.tsx` | Add | loading/stale/unavailable/empty/error 轻量占位 |
| `tests/helpers/fake-host.ts` | Add | 可控 Host observables/命令测试替身 |
| `tests/unit/selectors.test.ts` | Add | 资格/成员/排序/纯会话类型单测 |
| `tests/unit/activity-mapping.test.ts` | Add | 状态映射、观察时间与代际重置单测 |
| `tests/unit/session-hub-model.test.ts` | Add | 快照构造与稳定性单测 |
| `tests/unit/preferences.test.ts` | Add | 偏好 schema、存储失败与隐私单测 |
| `tests/integration/host-adapter.test.ts` | Add | 增量同步、命令、断线/重连与竞态集成测试 |
| `tests/integration/mount-adapter.test.ts` | Add | 锚点、折叠、重建、异常降级与清理（jsdom） |
| `tests/integration/lifecycle.test.ts` | Add | 30 次启停、清理、诊断隐私与旧代丢弃测试 |
| `tests/e2e/harness.ts` | Add | 隔离 DSH_HOME/宿主安装/合成数据/假模型/Playwright 夹具 |
| `tests/e2e/session-hub.spec.ts` | Add | 真实 Web 宿主主流程/关联/边界/共存 Playwright 验收 |
| `tests/e2e/perf.spec.ts` | Add | 压力与生命周期性能测量 |
| `docs/evidence/e2e-english-light.png` | Add | 英文 locale 真实宿主截图 |
| `docs/evidence/e2e-long-title-tooltip.png` | Add | 超长标题省略与 Tooltip 截图 |
| `docs/evidence/e2e-pinned-after-unpin.png` | Add | 插件取消置顶后截图 |
| `docs/evidence/e2e-pinned-dark-narrow.png` | Add | 暗色 760×600 抽屉真实宿主截图 |
| `docs/evidence/e2e-pinned-empty.png` | Add | 置顶清空空态与焦点恢复截图 |
| `docs/evidence/e2e-pinned-light.png` | Add | 亮色置顶列表真实宿主截图 |
| `docs/evidence/e2e-pinned-overlap.png` | Add | 运行中/置顶重叠截图 |
| `docs/evidence/e2e-running-active.png` | Add | 真实运行中会话截图 |
| `docs/evidence/e2e-running-empty.png` | Add | 运行中空态/面板位置截图 |
| `docs/evidence/perf-result.json` | Add | 压力测试原始测量报告 |
| `docs/evidence/reinstall-probe.json` | Add | 重装后真实页面探测 JSON |
| `docs/evidence/reinstalled-panel.png` | Add | 重装后唯一面板恢复截图 |
| `docs/evidence/uninstall-reinstall.txt` | Add | 隔离 Profile 卸载/重装日志与数据哈希 |
| `docs/evidence/uninstalled-native-sidebar.png` | Add | 插件卸载后原生侧栏完整截图 |
| `lib/index.js`（含 `.map`） | Add | `pnpm build` 生成的 Host 入口产物 |
| `lib/client.js`（含 `.map`） | Add | `pnpm build` 生成的 Client `__ModuleLoader__` bundle |
| `lib/types/**` | Add | `tsc -p tsconfig.build.json` 生成的中间 JS/类型产物 |
| `dist/dsh-session-hub-0.1.0.tgz` | Add | `pnpm pack` 生成的可安装包 |

## 5. Verification Checklist

### 主流程验证

- [ ] UI-01：展开侧栏后，`[data-dsh-session-hub-host]` 精确位于「更多」导航之后、`[data-slot="sidebar.workspaces"]`（原生「工作区」标题）之前；全页只有一个面板。
- [ ] UI-02：运行中/置顶切换无导航、无 pin 写入、无工作区展开；计数与当前 Tab 内容一致。
- [ ] UI-03：两列表为空时两个 Tab 均保留，各自显示正确空态，不显示假 0/加载中。
- [ ] UI-04：窄宽、小高度、长标题、重名均不溢出；同名会话不合并、不新增归属标签，按 ID 准确打开；原生工作区仍可访问。
- [ ] UI-05：zh/en、亮/暗主题、缩放、reduced-motion、键盘 Tab/方向键/Enter/Space 与焦点可见性正确。
- [ ] UI-06：大量会话时面板高度受限且独立滚动；原生工作区滚轮、触控板、拖拽自动滚动不回归。
- [ ] UI-07、UI-08、UI-09：多项目/多工作区/项目级置顶场景下，两 Tab 均单层会话列表，无项目/工作区行、名称、路径、副标题、树形或分组；项目改名不改变展示；项目本身不出现不计数；同名会话按 ID 去重与全局会话级排序。
- [ ] RUN-01、RUN-02：不同工作区启动/后台运行会话自动进入运行中，不依赖展开或当前选中；切换全局页面/当前会话不影响后台列表。
- [ ] PIN-01、PIN-02、PIN-03、PIN-04、PIN-05：原生置顶/取消同步无刷新；运行中图钉不误触打开且成员不变；置顶 Tab 取消后移出、活动仍留运行中；重叠正确；重启/刷新/同 Host 其他窗口同步且 UI 偏好独立。
- [ ] NAV-01、NAV-02：跨工作区及同名会话按 ID 打开原会话和原工作区，不新建；改名实时更新；工作区改名不改变行内容，移动后按最新上下文打开。
- [ ] SYNC-01：冷启动已有后台任务在首次 baseline 即被收录，不依赖先观察 start 事件。
- [ ] COMP-01、COMP-02：折叠/展开、热重载、侧栏重建后面板恢复同位置且不重复；锚点缺失/status 服务缺失时按功能安全降级，原生侧栏可用。
- [ ] REG-01、REG-02：新建会话、更多、搜索、筛选、新建工作区、会话菜单、拖拽排序、归档恢复、原生滚动、设置均与安装前一致。

### 关联流程验证

- [ ] RUN-03、RUN-04、RUN-05、RUN-06、RUN-07：等待审批/输入/恢复状态正确，暂不产生 token 不移除；完成/停止/失败终态移出运行中且不切当前会话；后台 job/已注册调度不误判；仅父普通会话显示、不显示内部子智能体；反复启停/乱序快照无重复/无旧代污染。
- [ ] PIN-06：权限拒绝、超时、并发图钉不造假成功、不污染 Host 状态、可恢复。
- [ ] NAV-03、NAV-04：归档/删除/恢复/失去权限严格过滤；无工作区与外部普通会话仅宿主可导航且合格时收录。
- [ ] SYNC-02、SYNC-03：断线期间完成/置顶变化显示 stale，重连成功基线后无过时行；不同 `origin + host.home` 指纹的连接域切换立即清旧数据；同 origin/home 的 Profile/身份热切换、以及 `session.list` 静默拉取失败因公开 API 无标识/错误状态而记录为宿主限制/`BLOCKED`，不得伪报已覆盖。
- [ ] COMP-03：与当前 `codex-style`/`claude-style`/archived-sessions/shell-selector/perf-freeze 等组合时不抢 slot、不覆盖第三方配置；锚点被破坏时面板不挂载并仅诊断一次，原生侧栏完整。
- [ ] REG-03：禁用/卸载/升级/回滚后面板消失或恢复，原生数据不变，无残留监听/观察器/节点。

### 边界情况验证

- [ ] 空/无标题（显示本地化「未命名」）、重复标题、无工作区、空白草稿、子智能体、侧边会话、归档、删除、恢复、不可解析置顶 ID、未知状态（`running=undefined`）。
- [ ] 状态服务缺失、Workspace 服务异常、初始加载/部分基线、断线保留旧数据、重连期间写入禁用、旧代响应晚到。
- [ ] 锚点缺失、多匹配、错误层级、折叠/展开、抽屉关闭/打开、侧栏 DOM 重建、HMR/StrictMode、多窗口。
- [ ] 小高度/窄宽度/长标题/缩放/中日韩字符；悬停设备与无悬停设备；键盘聚焦行被删除后的焦点转移且不抢主输入框。
- [ ] 滚轮/触控板惯性到上下边界不滚动宿主侧栏或原生列表；原生工作区列表滚轮、拖拽自动滚动无回归。
- [ ] 权限拒绝、超时、并发 pin、失败后宿主权威值回滚、unmount/断线后 Promise settle。
- [ ] 面板无周期 API 请求、无会话历史/正文读取、无遥测/外网调用、无 `dangerouslySetInnerHTML`。

### Test

- [ ] `pnpm test:unit`：Step 2/4 的全部纯函数与偏好单测通过。
- [ ] `pnpm test:integration`：Step 3/5/7 的伪 Host、jsdom 锚点与生命周期测试通过。
- [ ] `pnpm test:e2e`：隔离 Profile 的真实 Web GUI 测试通过；不可执行项标 `BLOCKED` 并记录原因。
- [ ] `pnpm test:e2e -- tests/e2e/perf.spec.ts`（或等价脚本）：压力与 30 次生命周期指标有实测记录。
- [ ] 当前项目无既有测试；以上为本次新增并通过的测试套件。

### Build

- [ ] `pnpm build` 生成 `lib/index.js` 与 `lib/client.js`，无构建错误。
- [ ] `lib/client.js` 使用 `window.__ModuleLoader__.load`，`id` 为 `dsh-session-hub`，共享模块仅 `require` 宿主基座（React/ReactDOM 19.3.1 等），无重复 React；`@tanstack/react-virtual` 若未使用则不出现在依赖/产物中。
- [ ] `pnpm pack` 生成 `.tgz`，并在隔离测试 Profile 完成安装→加载→卸载/回滚验证。

### Lint

- [ ] `pnpm lint`（oxlint，覆盖 `src` 与 `tests`）零错误；无未使用变量、未处理 Promise、非法全局样式/敏感日志。

### Typecheck

- [ ] `pnpm typecheck` 零错误；类型中不存在 workspace/project/path 展示字段；Host 服务、React 19.3.1 类型与已核实的 primitive props 对齐 0.3.0-rc.3。

### Real Host Evidence

- [ ] 记录宿主版本/commit（若无 commit 则说明）、运行端（Web/Desktop）、隔离 Profile、安装步骤、Playwright/测试日志、深浅主题/窄窗/断线/共存截图、性能原始数据；明确记录同 origin/home Profile 热切换限制与任何 `BLOCKED` 项。
- [ ] V1.1 验收矩阵每项在 `docs/acceptance.md` 标记 PASS/FAIL/BLOCKED；无未执行却填 PASS。

## 6. Execution Log

### Step 1 Completed

- Modified: 工程配置、`docs/host-contract.md`、`src/index.ts`、`src/client.ts`、`src/diagnostics.ts`。
- Changes: Gate 0 宿主契约调查；锁定 DSH `0.3.0-rc.3`/React `19.3.1`/Cordis `4.2.1`；建立两段式 build 与 `__ModuleLoader__` client wrapper。
- Verification: `pnpm typecheck`、`pnpm build`、`pnpm pack:check` 通过。

### Step 2 Completed

- Modified: `src/model/{types,selectors,activity-mapping,session-hub-model}.ts` 与 3 个单测。
- Changes: 纯会话资格/运行映射/代际观察时间/稳定排序/置顶顺序/无工作区字段模型。
- Verification: `pnpm test:unit` 通过。

### Step 3 Completed

- Modified: `src/adapters/host-adapter.ts`、`tests/helpers/fake-host.ts`、`tests/integration/host-adapter.test.ts`。
- Changes: 唯一 Host 订阅、命令委托、连接代际/只读缓存/重连基线、单飞行图钉、通用错误与旧代丢弃。
- Verification: 集成测试与 `pnpm typecheck` 通过。

### Step 4 Completed

- Modified: `src/preferences.ts`、`tests/unit/preferences.test.ts`。
- Changes: 仅 `{schemaVersion:1, activeTab}` 持久化、损坏/存储异常回退。
- Verification: 单测与类型检查通过。

### Step 5 Completed

- Modified: `src/adapters/mount-adapter.ts`、`src/components/SessionHubMount.tsx`、`tests/integration/mount-adapter.test.ts`。
- Changes: 唯一锚点发现/校验、宿主节点插入、MutationObserver/折叠/重建生命周期与降级诊断。
- Verification: jsdom 集成测试、build 通过。

### Step 6 Completed

- Modified: `src/locale.ts`、`src/styles.ts`、`src/components/{PanelState,SessionTabs,SessionRow,SessionList,SessionHubPanel,SessionHubMount}.tsx`、`src/client.ts`。
- Changes: 双 Tab 单行 UI、计数/空态/stale/错误、图钉/Tooltip/键盘/滚动隔离、zh/en、前缀样式、`shell.overlay` 接线。
- Verification: typecheck/build/单测/集成通过；client bundle 仅保留宿主共享 require。

### Step 7 Completed

- Modified: `src/components/SessionHubPanel.tsx`、`src/adapters/host-adapter.ts`、`src/preferences.ts`、`tests/helpers/fake-host.ts`、`tests/integration/lifecycle.test.ts`。
- Changes: 卸载异步守卫、诊断去重/恢复、30 次启停清理、样式引用计数与静态审计。
- Verification: 24 项集成测试通过；`pnpm lint` 0 errors/0 warnings。

### Step 8 Completed

- Modified: E2E 夹具/规格、`src/components/SessionList.tsx` 焦点恢复补强、`README.md`、`docs/acceptance.md`、`docs/host-contract.md`、`docs/evidence/*`、最终构建与 `.tgz`。
- Changes: 隔离真实 Web 宿主安装/运行/合成数据/假模型；主流程、边界、偏好、运行/置顶、焦点、暗色窄窗、英文、卸载/重装、压力与 30 次折叠验证。
- Verification: 见 `docs/acceptance.md`；实际执行项标 PASS，未执行/宿主限制项（Desktop、第三方皮肤共存、100 并发 live agent snapshot→UI 等）如实标 BLOCKED。

## 7. Plan Adjustments

无 Plan Conflict，未扩大计划范围。Step 8 新增的 `tests/e2e/harness.ts`、`playwright.config.ts` 与 `docs/evidence/*` 均属于本计划 Step 8 明确允许的「必要的 e2e 启动/fixture 脚本」「验收日志/截图引用」。
