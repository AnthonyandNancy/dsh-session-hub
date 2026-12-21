# dsh-session-hub

独立客户端插件（包清单声明 `engines.dsh: >=0.3.0-rc.3`）：在 DSH 侧栏「更多」下方、原生「工作区」标题上方增加一个纯会话的双 Tab 收纳面板。

- **运行中**：汇总 Host 中可访问、可导航、非内部、未归档且处于运行/等待状态的普通会话，跨工作区、不受侧栏展开或当前选中影响。
- **置顶**：仅展示原生全局置顶集合与合格会话的交集，严格跟随 Host `pinnedSessionIds` 的最近置顶优先顺序。
- 两 Tab 都是单层平铺的单行会话列表，不出现项目/工作区行、名称、路径、副标题、分组或项目级计数。
- 打开、置顶、取消置顶全部委托给原生 `uiWorkspace` 命令，因此与原生 UI 及同一 Host 的其他客户端保持同步。

## 环境要求

- DSH 版本 `>=0.3.0-rc.3`（`package.json` 的 `engines.dsh` 声明为 `>=0.3.0-rc.3`）；本仓库实现与自动化验收基于 `0.3.0-rc.3` 的宿主 API 契约，其他版本未逐一实测。
- 浏览器端共享模块由宿主提供：React/ReactDOM `19.3.1`、`@deepseek-ai/dsh-client-ui-primitives/client`。插件不携带第二份 React。
- 构建/测试需要 Node.js（已验证 Node `24.19.0`；宿主包声明的 `^24.22.3 || >=26.13.1` 会产生 engine warning，但本次 Web 实测可运行）与 pnpm `10.x`。

## 安装

### 1. 构建与打包

```bash
pnpm install --frozen-lockfile
pnpm build
pnpm pack --pack-destination dist
```

产物：

- `lib/index.js`：最小 Host 入口。
- `lib/client.js`：浏览器端 `window.__ModuleLoader__.load({ id: 'dsh-session-hub', factory })` bundle。
- `dist/dsh-session-hub-0.1.0.tgz`：可安装包（包含 `lib/`、`cordis.patch.yml`、`README.md`）。

### 2. 安装到测试/指定 Profile

强烈建议先在临时隔离的 `DSH_HOME` 或专用测试 Profile 中验证，不要直接改动日常 Profile。

```bash
# 示例：初始化隔离 Web Profile（需使用满足 engines.dsh: >=0.3.0-rc.3 的 DSH CLI）
export DSH_HOME=/path/to/isolated-dsh-home
dsh web --help
dsh plugin --profile web add /absolute/path/to/dsh-session-hub-0.1.0.tgz
```

若不使用全局 `dsh`，本仓库验证过的等价方式是：

```bash
DSH_HOME=/path/to/isolated-dsh-home pnpm dlx @deepseek-ai/dsh plugin --profile web add <tgz 绝对路径>
```

安装成功后，Profile 的 `package.json` 会在 `dsh.profile.bundles` 中追加 `dsh-session-hub`，并将本地 tgz 记录到依赖。启动 Web Profile：

```bash
DSH_HOME=/path/to/isolated-dsh-home pnpm dlx @deepseek-ai/dsh web --no-open --host 127.0.0.1 --port 0
```

打开输出中的地址，面板应位于侧栏「更多」下方、原生「工作区」标题上方，全页唯一。

## 升级、禁用、卸载与回滚

### 升级

```bash
pnpm build && pnpm pack --pack-destination dist
dsh plugin --profile <profile> add /absolute/path/to/dsh-session-hub-0.1.0.tgz
```

本环境实测了移除后重新安装同一版本 tarball；跨版本原地升级与热重载未作为本轮实测项（见 `docs/acceptance.md`）。

### 禁用 / 卸载

```bash
dsh plugin --profile <profile> remove dsh-session-hub
```

或在 Profile 的 `dsh.profile.bundles` 中移除 `dsh-session-hub`（推荐使用 `plugin remove`，避免手改遗漏）。

隔离 Profile 实测结果：卸载后面板节点、样式节点与 `dsh-session-hub` 配置行均消失，原生侧栏工作区/会话仍完整可用；`workspace.json` 在工作区/置顶/归档层面不受插件包装卸影响。

### 回滚

保留上一版 `.tgz`，执行 `dsh plugin --profile <profile> add /path/to/previous.tgz` 即可恢复上一版本；无需迁移任何插件数据（插件不拥有数据库或 Host 侧存储）。

## 权限、隐私与偏好

- 插件不读取、不持久化、不记录会话正文、prompt、标题、ID、工作区路径、凭据或 token。
- 诊断输出只有 `[dsh-session-hub@0.1.0] <CODE>`（版本 + 稳定错误码），同一活动错误去重，不包含原始异常文本或会话信息。
- 唯一浏览器偏好键：`dsh.session-hub.preferences.v1`，值仅允许 `{"schemaVersion":1,"activeTab":"running"|"pinned"}`。损坏/非法值回退到 `running`，存储异常时退化为内存态。
- 偏好天然按浏览器 origin/localStorage 作用域隔离，不写入 Profile 或 Host 数据。
- 会话标题只以 React 文本渲染，不使用 `dangerouslySetInnerHTML`；无遥测、无外网请求、无轮询、无会话历史拉取。

## 已知限制（Host 契约决定）

1. **Profile/身份隔离**：公开客户端 API 不提供稳定 Profile/principal ID。偏好只按 origin/localStorage 隔离；插件可用 `origin + host.home` 指纹在连接域变化时清空旧数据，但同 origin/home 的 Profile 热切换无法从公开 API 区分，需要页面重载。
2. **`openSession` 异步错误不可见**：`uiWorkspace.openSession(sessionId)` 是同步 `void`，只能捕获同步失败；异步历史打开错误由宿主 Conversation 处理，插件不伪造错误状态。
3. **无运行开始时间**：`SessionStatus` 不暴露运行开始时间；运行中列表使用当前连接代内首次观察到的进入时间（仅内存），首次 baseline 未定时按稳定 ID 回退排序。
4. **`session.list` 静默失败**：`SessionListState` 不暴露列表错误，且 `sessions.refresh()` 在拉取失败时仍会 resolve。重连基线为 best-effort；严格「静默拉取失败后不得保留旧行」无法仅凭公开 API 保证，属于宿主 API 限制。
5. **侧边会话**：`origin: 'side'` 与 `subagent` 一样被排除，以对齐原生 `sessionVisible` 的普通会话语义；`rewind` 与 `migration-required` 保留。
6. **Desktop**：本环境完成了隔离 DSH Web 宿主的真实安装、交互、性能与卸载/重装验证；Desktop 运行端（Electron）的折叠/抽屉/HMR/卸载未执行，验收中标记为 `BLOCKED`。
7. **第三方侧栏皮肤共存**：当前机器 Profile 里的 `codex-style`、`claude-style` 等皮肤未安装到隔离测试 Profile 中做组合实测；锚点缺失/多匹配/层级错误与侧栏重建在集成测试中覆盖，真实宿主遇到破坏性皮肤时会安全不挂载并仅诊断一次。该项在验收中标记为 `BLOCKED`。
8. **压力覆盖**：压力规格实测了 100 工作区 / 1000 会话 / 100 置顶；「100 个同时运行的真实 Agent」无法由隔离 Web 夹具提供，因此该项 snapshot→UI P95 标记为 `BLOCKED`，未伪报达标。

## 开发与验证

```bash
pnpm typecheck
pnpm lint
pnpm test:unit
pnpm test:integration
pnpm test
pnpm test:e2e   # 构建并在隔离临时 DSH_HOME 中启动真实 Web 宿主 + Playwright
pnpm build
pnpm pack:check
```

说明：

- `pnpm test:e2e` 会自动创建临时 `DSH_HOME`、启动本地假模型 provider、初始化 Profile、安装当前 tarball，并在结束时清理；不会读取或写入日常 Profile。
- E2E 需要一个可用的 Chromium。可通过 `PLAYWRIGHT_CHROMIUM_EXECUTABLE` 指定；未指定时会查找本机 `ms-playwright/chromium-*` 缓存。
- `tests/e2e/perf.spec.ts` 的结果写入 `docs/evidence/perf-result.json`。
- 验收矩阵与真实宿主证据见 [`docs/acceptance.md`](docs/acceptance.md)，宿主契约见 [`docs/host-contract.md`](docs/host-contract.md)。

## 架构速览

- `src/adapters/host-adapter.ts`：唯一 Host 订阅、命令、连接代际/只读缓存与 stale 标记。
- `src/adapters/mount-adapter.ts`：校验并维护 `[data-slot="sidebar.workspaces"]` 前的唯一宿主节点；监听侧栏重建与折叠。
- `src/model/*`：纯会话模型与选择器；类型中不存在 workspace/project/path/cwd 展示字段。
- `src/components/*`：`shell.overlay` 无内容挂载器通过 Portal 渲染双 Tab 面板。
- `src/locale.ts` / `src/styles.ts`：zh/en 文案与 `data-dsh-session-hub-style` 生命周期管理的受控 `<style>`。

License: MIT
