# DSH Session Hub — V1.1 Acceptance Report

> 本报告只把实际执行的测试/真实宿主操作标记为 `PASS` 或 `FAIL`；未执行、无法在隔离环境构造的项明确标记为 `BLOCKED`，不以 mock/推断代替真实宿主证据。

## 1. 验收环境与隔离措施

| 项目 | 实测值 |
| ---- | ------ |
| 目标宿主 | `@deepseek-ai/dsh@0.3.0-rc.3` |
| 宿主 commit | 未暴露（安装包只提供 semver；不以 `0.2.2` 源码替代） |
| 运行端 | DSH Web（`pnpm dlx @deepseek-ai/dsh@0.3.0-rc.3 web --no-open --host 127.0.0.1 --port 0`） |
| Node / pnpm | Node `v24.19.0`（宿主 engine 声明 `^24.22.3 || >=26.13.1`，有 warning，实测可运行）/ pnpm `10.34.5` |
| OS / CPU / 内存 | Windows `10.0.26100` / 13th Gen Intel Core i5-13400 / 31.8 GB |
| 浏览器 | Playwright `1.66.1` + 本机 Chromium 1234 缓存（显式 `executablePath`） |
| 隔离方式 | 每次 E2E 创建临时目录 `dsh-session-hub-e2e-*` 作为 `DSH_HOME`；不读取/写入日常 `desktop` Profile；结束后清理临时目录与进程 |
| 合成数据 | 仅写入隔离 `DSH_HOME` 的 Host 格式会话日志、投影缓存、`workspace.json`；测试用本地回环假 OpenAI 兼容模型端点，无真实模型/凭据/网络外呼 |
| 安装包 | `dist/dsh-session-hub-0.1.0.tgz`（70 KB，SHA-256 `f31919d8cae5aecc15a8122065fd0d4d96bc6e4ff953b0283b4f85007b37a9f7`） |

隔离 Profile 操作流程（实际执行）：

1. `DSH_HOME=<temp> DSH web --help` 初始化 `web` Profile。
2. `DSH_HOME=<temp> dsh plugin --profile web add <tgz 绝对路径>` 安装插件；确认 `package.json` 的 `dsh.profile.bundles` 含 `dsh-session-hub`。
3. 启动 Web 宿主并加载页面，等待连接 generation 就绪，面板从加载态进入真实列表。
4. 卸载/重装验证使用另一份仅存在于临时目录的隔离 `DSH_HOME`（见 `docs/evidence/uninstall-reinstall.txt`）。

## 2. 自动化测试结果

| 命令 | 结果 | 说明 |
| ---- | ---- | ---- |
| `pnpm test:unit` | PASS — 23/23 | 选择器、活动映射、快照构造、偏好 schema/存储失败/隐私 |
| `pnpm test:integration` | PASS — 24/24 | HostAdapter、MountAdapter(jsdom)、生命周期/诊断/样式审计 |
| `pnpm test:e2e` | PASS — 8/8（最终全量实测） | 7 个真实 Web 宿主主流程/边界用例 + 1 个压力/30 次折叠用例 |
| `pnpm lint` | PASS — 0 errors / 0 warnings | oxlint 覆盖 `src` 与 `tests` |
| `pnpm typecheck` | PASS | `tsc --noEmit` |
| `pnpm build` | PASS | 生成 `lib/index.js`、`lib/client.js`、`lib/types` |
| `pnpm pack:check` / `pnpm pack --pack-destination dist` | PASS | 产出可安装 `.tgz` |

`lib/client.js` 运行时 `require` 仅含宿主基座：`react`、`react/jsx-runtime`、`react-dom`、`@deepseek-ai/dsh-client-ui-primitives/client`；无内置第二份 React，无 `@tanstack/react-virtual`（未触发虚拟化 Plan Adjustment）。

## 3. 证据索引

### 截图（均为隔离 Web Profile 实拍）

| 文件 | 场景 |
| ---- | ---- |
| `docs/evidence/e2e-running-empty.png` | 亮色 1280×820；运行中 Tab 空态、计数、位置 |
| `docs/evidence/e2e-pinned-light.png` | 亮色；置顶 3 行、同名/未命名、无工作区泄露 |
| `docs/evidence/e2e-pinned-dark-narrow.png` | 暗色 760×600；抽屉打开后面板在屏内、无横向溢出 |
| `docs/evidence/e2e-english-light.png` | 英文 locale：`Running` / `Pinned` / `No running sessions` |
| `docs/evidence/e2e-long-title-tooltip.png` | 超长中文标题省略 + 悬停 Tooltip 完整标题 |
| `docs/evidence/e2e-pinned-after-unpin.png` | 插件点击取消置顶后列表/计数更新 |
| `docs/evidence/e2e-running-active.png` | 真实假模型运行中会话自动进入运行中 Tab |
| `docs/evidence/e2e-pinned-overlap.png` | 运行中会话被置顶后的重叠与完成态 |
| `docs/evidence/e2e-pinned-empty.png` | 清空置顶后的空态与焦点回到 Tab |
| `docs/evidence/uninstalled-native-sidebar.png` | 卸载插件后原生侧栏完整、无插件节点/样式 |
| `docs/evidence/reinstalled-panel.png` | 重新安装后唯一面板恢复、置顶与工作区数据保留 |

### 日志与原始数据

| 文件 | 内容 |
| ---- | ---- |
| `docs/evidence/perf-result.json` | 压力规格的机器可读原始测量结果 |
| `docs/evidence/uninstall-reinstall.txt` | 隔离 Profile 卸载/重装命令输出、原生数据哈希与计数 |
| `docs/evidence/reinstall-probe.json` | 重装后真实页面探测结果（唯一宿主/面板/样式、Tab 计数、置顶行、工作区数） |

## 4. V1.1 验收矩阵

### 4.1 主流程

| ID | 验收要求 | 状态 | 证据与说明 |
| -- | -------- | ---- | ---------- |
| UI-01 | 唯一面板位于「更多」底部之后、`sidebar.workspaces`（原生工作区标题）之前 | PASS | E2E test 1：`[data-dsh-session-hub-host]`=1、面板=1、`nextElementSibling[data-slot="sidebar.workspaces"]`；实测 More 底 222px、面板 232–302px、工作区标题顶 302px；见 `e2e-running-empty.png`、`e2e-pinned-light.png` |
| UI-02 | 双 Tab 切换无导航/无 pin 写入/无工作区展开；计数与内容一致 | PASS | E2E test 1/2：运行中 0 / 置顶 3 切换，行数=计数；切换仅写偏好 `activeTab`，适配层无命令调用；Tab 键盘 ArrowLeft/Right/Home/End 用例见 test 2 |
| UI-03 | 两列表为空时两个 Tab 均保留并显示各自空态，不伪造 0/加载 | PASS | E2E test 1：`运行中 0` +「暂无运行中的会话」；E2E test 7 清空后 `置顶 0` +「暂无置顶会话」；`e2e-pinned-empty.png` |
| UI-04 | 窄宽、小高度、长标题、重名不溢出；同名按 ID 打开；原生工作区可达 | PASS | E2E test 1 同名两行（S4/S2）分别存在且未合并；test 3 按 ID 打开 S4；test 5 长标题省略（`scrollWidth > clientWidth`、`nowrap`、`ellipsis`）且面板无横向溢出、Tooltip 显示完整标题；test 2 760×600 抽屉打开无溢出且原生工作区可见；`e2e-pinned-dark-narrow.png`、`e2e-long-title-tooltip.png` |
| UI-05a | zh/en、亮/暗主题、键盘与焦点可见、reduced-motion | PASS | E2E test 2：Tab 键盘与 focus；`prefers-reduced-motion: reduce` 时 pin transitionDuration 为 `0s`；暗色 760×600 截图；E2E test 3 英文 locale 断言 `Session hub` / `Running 0` / `Pinned 3` / `No running sessions`；`e2e-english-light.png` |
| UI-05b | 浏览器缩放 / 高 DPI 缩放 | BLOCKED | 仅执行 DPR 1 正常与 760×600 视口；未单独模拟浏览器 zoom/DPR 变化 |
| UI-06 | 大量会话面板限高并独立滚动；不破坏原生滚动 | PASS | `perf.spec.ts`：100 置顶行，列表 `scrollHeight=3200`、`clientHeight=128`（4×32 上限）、`overflow-y:auto`；真实滚轮使列表滚动 180px 且 `[data-sidebar-scrollport]` scrollTop 不变；面板 `overscroll-behavior: contain`；E2E test 2 事件冒泡探针为 0 |
| UI-07/08/09 | 纯会话平铺；无项目/工作区行、名称、路径、分组/项目计数；同名不合并；全局会话排序 | PASS | 单测 + `buildHubSnapshot` 禁止字段断言；E2E test 1 面板文本不含 `Alpha Project`/`Beta Project`/`default-workspace`/`已归档会话`；置顶顺序严格等于宿主 `pinnedSessionIds`（`[S4,S2,S5]` → `[S1,S2,S5]`）；同名会话按 ID 保留；归档/空白过滤 |
| RUN-01/02 | 不同工作区运行/后台会话自动进入运行中，不受展开/当前选中影响 | PASS | E2E test 7（运行中用例）：通过真实 UI 向本地假模型发送消息后 `运行中 0→1`，行状态「运行中」；置顶该行后 `置顶 4` 且运行中仍 1；切换到另一工作区（Alpha）会话后后台运行行仍保留；假模型完成后 `运行中 1→0` 自动移除；集成测试另证无工作区注册的合格会话仍被汇总 |
| PIN-01 | 原生置顶→插件实时同步（无刷新） | PASS | E2E 原生用例：原生 Alpha 行点击「置顶会话」后，置顶计数 2→3，置顶 Tab 行顺序 `[S1,S2,S5]`，无需刷新 |
| PIN-02 | 插件取消置顶→宿主/原生同步 | PASS | E2E test 3：点击插件图钉取消 S4，计数 3→2，列表 `[S2,S5]`，轮询 Host `workspace.json` 中 S4 已移除；`e2e-pinned-after-unpin.png` |
| PIN-03 | 运行中图钉不误触打开且成员不变；重叠正确 | PASS | E2E 运行中用例：运行中行点击图钉后 `置顶 4` 且 `运行中 1`；完成后该行同时保留在置顶 Tab 首位；`e2e-pinned-overlap.png`。图钉按钮 `stopPropagation`，不触发打开 |
| PIN-04 | 置顶 Tab 取消后移出；运行中活动仍保留在运行中；重叠/完成语义正确 | PASS | E2E test 3 + E2E 运行中用例；集成测试 `initial projection becomes ready and exposes running/pinned overlap` |
| PIN-05a | 刷新/重启持久化；UI 偏好独立 | PASS | E2E test 3 刷新后 pinned Tab 自动恢复且 localStorage 为 `{"schemaVersion":1,"activeTab":"pinned"}`；手工隔离 Web 宿主重启后合成置顶行保持；偏好不写 Host |
| PIN-05b | 同 Host 多窗口实时同步 | BLOCKED | 未在真实宿主同时打开两个窗口做实时互推；适配层订阅 Host workspace observable，集成测试覆盖多观察者同步语义 |
| NAV-01 | 跨工作区/同名会话按 ID 打开原会话，不新建 | PASS | E2E test 3：置顶页第一行（S4，Beta 工作区）打开后其主按钮 `aria-current="true"`、行带 `rowSelected`；主视图同步选择（含 duplicate title 区分） |
| NAV-02a | 改名/归档等 Host 增量导致的数据更新 | PASS（集成） | `host-adapter.test.ts`「archive and rename increments update projection without workspace fields」；纯模型由快照派生 |
| NAV-02b | 真实宿主改名/移动工作区后即时更新与最新上下文打开 | BLOCKED | 未在隔离真实宿主中执行交互式重命名/拖拽移动；不以集成测试替代真实宿主证据 |
| SYNC-01a | 冷启动 baseline 投影（含运行/置顶重叠、选中会话解析） | PASS（集成） | `host-adapter.test.ts` 初始投影、`activeSessionId resolves mainView...`；`activity-mapping.test.ts` baseline 观察 |
| SYNC-01b | 真实宿主冷启动时已存在后台运行任务直接收录 | BLOCKED | 真实宿主运行中用例为页面内启动；隔离夹具无法在冷启动前构造真实 live Agent |
| COMP-01a | 侧栏折叠/展开恢复同位置且不重复；抽屉开关 | PASS | E2E test 2：折叠后 host/panel=0，展开后=1 且紧邻 `sidebar.workspaces`；暗色 760×600 抽屉打开面板在屏内；原生 `data-sidebar-toggle` 可用 |
| COMP-01b | 真实宿主 HMR 热重载 | BLOCKED | 未触发真实宿主 HMR；集成测试覆盖重复 start/dispose 与重建 |
| COMP-02a | 锚点缺失/多匹配/错误层级/重建安全降级，仅诊断一次，原生侧栏可用 | PASS（集成/jsdom） | `mount-adapter.test.ts` 全部锚点/折叠/重建/清理用例；`lifecycle.test.ts` 诊断恢复/再次报告；无真实宿主破坏性锚点截图（该环境没有第三方皮肤破坏） |
| COMP-02b | 状态服务缺失/撤回时不阻塞置顶与安全降级 | PASS（集成） | `optional status source attaches and detaches without blocking pinned rows`；真实宿主已挂载状态服务 |

### 4.2 关联流程

| ID | 验收要求 | 状态 | 证据与说明 |
| -- | -------- | ---- | ---------- |
| RUN-03a | 审批/计划审查/回答/等待/失败/未读/未知状态的纯映射 | PASS（单测/集成） | `activity-mapping.test.ts`、`host-adapter.test.ts`「pending interaction marks waiting and contributes to running」及状态撤回/失败/未读单测 |
| RUN-03b | 真实宿主等待审批/输入/恢复、停止、失败、后台 job/调度不误判、子智能体隐藏 | BLOCKED | 真实 Web 夹具只驱动了流式文本完成；未构造真实审批/提问/失败/终止与子智能体实时场景（子智能体/侧边会话资格已在模型/集成层覆盖） |
| PIN-06a | 权限拒绝/超时/并发/乱序不造假成功、不污染 Host、可恢复 | PASS（集成） | `host-adapter.test.ts`：optimistic-free、single-flight、旧代完成丢弃、失败通用错误、无 Host 污染；`writeBlocked` workspace error 用例 |
| PIN-06b | 真实宿主权限拒绝与超时场景 | BLOCKED | 隔离 Profile 使用本地合成模型与管理权限，未触发真实权限拒绝/RPC 超时 |
| NAV-03a | 归档/空白/子智能体/侧边会话过滤；不可解析置顶 ID 去除 | PASS | E2E test 1：归档 S3 与空白默认会话不出现；模型/快照单测覆盖 `origin: subagent/side/blank/archived` 与不可解析置顶 ID |
| NAV-03b | 真实宿主删除/恢复/失去权限流程 | BLOCKED | 未执行真实宿主删除/恢复与权限收回交互 |
| NAV-04 | 无工作区/外部普通会话仅当 Host 可导航且合格时收录 | PASS（集成） | `host-adapter.test.ts` 以空 workspace items 运行，仍按 Host 会话列表/状态投影合格会话；不按工作区归属过滤 |
| SYNC-02a | 断线保留旧数据并 stale、写禁用、重连重建、旧代丢弃 | PASS（集成） | `host-adapter.test.ts` disconnect stale/blocked/reconnect、domain fingerprint、旧完成忽略；面板 stale banner/写禁用代码路径 |
| SYNC-02b | 断线期间真实宿主页面截图 + 重连基线 | BLOCKED | 未在真实宿主主动断网/中断连接采集 stale 截图；集成层已覆盖行为 |
| SYNC-02c | 同 origin/home Profile 热切换、`session.list` 静默拉取失败 | BLOCKED（Host API 限制） | 公开 API 无稳定 Profile ID；`SessionListState` 无错误、`refresh()` 静默 resolve；已在 README/host-contract/验收记录，不伪报覆盖 |
| SYNC-03 | 不同 `origin + host.home` 连接域切换立即清旧数据 | PASS（集成） | `host-adapter.test.ts`「domain fingerprint change immediately clears old domain data」 |
| COMP-03a | 锚点被破坏时安全不挂载、仅诊断一次、原生侧栏完整 | PASS（集成） | `mount-adapter.test.ts` + `lifecycle.test.ts`；诊断仅版本+错误码 |
| COMP-03b | 与 `codex-style`/`claude-style`/archived-sessions/shell-selector/perf-freeze 组合共存 | BLOCKED | 未将当前机器 Profile 的第三方皮肤安装进隔离测试 Profile 做组合实测；未修改任何第三方配置 |
| REG-03a | 禁用/卸载/重装/回滚：面板消失/恢复、原生数据不变、无残留 | PASS | `uninstall-reinstall.txt`：移除后 bundles 去掉插件，重装恢复；`workspace.json` SHA-256 在 clean remove/add 前后均为 `74696dda...86d05`，会话日志/投影缓存/工作区/置顶/归档计数不变；`uninstalled-native-sidebar.png` 显示 host/panel/style=0 且原生侧栏完整；`reinstall-probe.json` 显示重装后 host/panel/style=1、置顶 3 行恢复、无 pageErrors |
| REG-03b | 跨版本升级 / 真实 HMR | BLOCKED | 未执行跨版本升级包与真实 HMR；同一版本 remove/add 已验证 |

### 4.3 原生回归与边界

| ID | 验收要求 | 状态 | 证据与说明 |
| -- | -------- | ---- | ---------- |
| REG-01 | 新建会话、更多、搜索、筛选、新建工作区、会话菜单、拖拽排序、归档恢复、原生滚动、设置无回归 | BLOCKED（部分） | 真实宿主已验证：原生工作区展开/折叠、原生会话渲染、原生置顶按钮、原生侧栏在插件卸载后完整、原生列表滚轮未被面板截获（`perf-result.json` sidebarScrollTop 不变）。搜索/筛选/拖拽排序/归档恢复/设置页交互未在本次 E2E 中逐一操作，不能填 PASS |
| REG-02 | 原生行与插件行状态一致；滚轮/触控板不互侵 | PASS（已测范围） | 原生置顶/取消置顶双向一致；原生侧栏“进行中”与插件运行中同步；面板滚轮隔离真实测试（列表滚动 180px，宿主 scrollTop 不变）；触控板惯性到边界与拖拽自动滚动未单独自动化 → 该子项 `BLOCKED` |
| B-01 | 空/无标题（本地化「未命名」）/重复标题/空白草稿/子智能体/侧边/归档/不可解析置顶 ID/未知状态 | PASS | E2E test 1：未命名回退「未命名」、同名两行、空白/归档过滤；单测覆盖 subagent/side/blank/archived、去重、未知状态清空派生标志 |
| B-02 | 无工作区/外部普通会话 | PASS（集成） | HostAdapter 不依赖 workspace membership；workspace items 为空时仍投影合格会话 |
| B-03 | 删除/恢复真实宿主流程 | BLOCKED | 归档集合过滤已测；真实删除/恢复交互未执行 |
| B-04 | 状态服务缺失、Workspace 服务异常、初始加载/部分基线、断线写禁用、旧代响应晚到 | PASS（集成） | `host-adapter.test.ts` 对应用例；面板在 `readiness=loading` 显示加载态、stale 显示过期横幅、workspace error 时 pinnedUnavailable 且写禁用 |
| B-05 | 锚点缺失/多匹配/错误层级、折叠/展开、抽屉关闭/打开、侧栏重建 | PASS（集成 + 部分真实） | `mount-adapter.test.ts` 全锚点/重建/折叠用例；E2E collapse/restore + 760×600 抽屉从关闭到打开 |
| B-06 | HMR/StrictMode/多窗口真实场景 | BLOCKED | 集成测试的重复 start/dispose 30 次无残留；真实 HMR/StrictMode/多窗口实时场景未执行 |
| B-07 | 小高度/窄宽/长标题/CJK/键盘聚焦行删除后的焦点转移且不抢输入框 | PASS（已测范围） | E2E：760×600、长中文标题 + Tooltip、键盘 Tab 切换；键盘激活图钉删除行后焦点不会落到 `body`：焦点仍在列表内/落到 body 时插件恢复到下一行主按钮，若原生宿主已把焦点移到主输入框则插件不抢回；最后一行删除后焦点回到 pinned Tab 或保留宿主主输入框（`e2e-pinned-empty.png`）；无悬停设备/极小高度未单独执行 |
| B-08 | hoverless 设备、浏览器缩放 | BLOCKED | 未启用 hoverless 触控模拟或浏览器缩放自动化 |
| B-09 | 权限拒绝、超时、并发 pin、失败回滚、unmount 后 Promise settle | PASS（集成） | 单元/集成命令并发、旧代忽略、失败通用错误；UI 命令回调有 mountedRef 防 unmount 后 setState；真实超时/权限拒绝未在真实宿主触发 |
| B-10 | 无周期 API/无历史正文读取/无遥测/无外网/无 `dangerouslySetInnerHTML` | PASS | `lifecycle.test.ts` 静态审计扫描全部 `src`；真实宿主浏览器网络仅本地 DSH `/api/...`、插件 bundle 与远程多路复用 WebSocket；无外网请求；`lib/client.js` 无 HTML 注入 |

## 5. 真实宿主证据细节

### 5.1 会话/显示

- 合成数据：Alpha/Beta 两个项目工作区 + 默认工作区；普通会话 5 个（含同名 2 个、无标题 1 个、归档 1 个）、空白默认会话 1 个；置顶按 Host 权威顺序 `[S4, S2, S5]`。
- 初始真实页面（全新浏览器上下文）：`运行中 0 / 置顶 3`；置顶 Tab 行 ID 顺序 `[S4, S2, S5]`，标题 `同名会话 / 同名会话 / 未命名`，状态「空闲」；`已归档会话`、空白默认会话、工作区名称/路径均未出现在面板。
- 原生置顶 S1 后：`置顶 3`，顺序 `[S1, S2, S5]`，标题含超长中文标题（省略）+ 悬停完整 Tooltip。
- 假模型运行用例：发送 `请确认这次运行测试` → `运行中 1`，行标题取自宿主（用户 prompt/宿主标题结果），状态「运行中」；点击运中行图钉 → `置顶 4` 且仍 `运行中 1`；切换到另一工作区（Alpha）会话后后台行仍在；约 8 秒后假模型完成 → `运行中 0`，置顶 Tab 保留该会话在首位，顺序 `[runningId, S1, S2, S5]`（注：跨新浏览器连接时 Host 可能尚未把新会话投影进 session list，插件按「原生置顶集合 ∩ 合格会话」正确过滤不可解析 ID，这一点也由清空用例中的 Host 文件残留 ID 与 UI 空态差异印证）。

### 5.2 性能（PERF-01）

原始数据：`docs/evidence/perf-result.json`。

| 指标 | 实测 | 目标 | 结论 |
| ---- | ---- | ---- | ---- |
| 数据规模 | 100 工作区 / 1000 会话 / 100 置顶 / 0 运行中 | 100 / 1000 / 100 / 100 | 部分：100 运行中真实 Agent 无法由隔离夹具提供，`BLOCKED` |
| 初始可交互（含连接就绪） | 约 10.9–16.3 s（最终运行 16.3 s） | 仅记录基线 | 记录（Host 连接 generation 启动约数秒 + 会话列表/侧栏渲染；随机器负载波动） |
| Tab 切换 P95（20 次，rAF 到绘制） | **34.1 ms**（最终运行；历史 34.5 ms，均 ≤100 ms） | ≤100 ms | PASS |
| 列表视觉上限/独立滚动 | 100 行 DOM，clientHeight 128px（4×32），scrollHeight 3200px；真实滚轮 +180px，宿主 scrollTop 不变 | 限高 4 行且独立滚动 | PASS |
| 快照→UI P95（100 运行中） | 未采集 | ≤200 ms | BLOCKED（无 100 个真实并发 live agent 夹具；不伪造数据） |
| 30 次折叠/恢复 | 最终 hosts=1 / panels=1 / styles=1 / nextSlot=`sidebar.workspaces` | 无累积/重复 | PASS |
| 30 次 HostAdapter 启停（集成） | 所有 Observable listenerCount=0，refresh 调用=0 | 无残留/无轮询 | PASS |

硬件/运行端：Win32 `10.0.26100`，i5-13400，31.8 GB，DSH Web `0.3.0-rc.3`，DPR 1，无头 Chromium。

### 5.3 卸载 / 重装 / 回滚

见 `docs/evidence/uninstall-reinstall.txt`、`uninstalled-native-sidebar.png`、`reinstalled-panel.png`、`reinstall-probe.json`。

- `plugin remove dsh-session-hub`：Profile bundles 由 `[dsh-base, dsh-web-app, dsh-session-hub]` 变为 `[dsh-base, dsh-web-app]`；`workspace.json` SHA-256 保持 `74696dda...`。
- 卸载后真实启动页面：`[data-dsh-session-hub-host]`=0、面板=0、样式=0；原生侧栏与 Alpha/Beta/默认工作区及会话仍存在，无 page error。
- 重新安装同一 `.tgz`：bundles 恢复；`workspace.json` 哈希仍为 `74696dda...`；会话日志/投影缓存/工作区/置顶/归档计数不变。
- 重装后真实页面：host=1、panel=1、style=1、nextSlot=`sidebar.workspaces`、`运行中 0 / 置顶 3`，置顶行 `[S1, S2, S5]`，无 pageErrors。

## 6. BLOCKED 项汇总

| 阻碍/未执行项 | 原因 |
| ------------- | ---- |
| 100 个真实并发运行会话下的 snapshot→UI P95 | 隔离 Web 夹具没有创建 100 个真实 live agent 的公开测试入口；未伪造数据 |
| Desktop（Electron）运行端挂载/折叠/主题/滚轮/HMR/卸载 | 本轮只在隔离 DSH Web 运行端验证；未使用/启动日常 Desktop 应用与 Profile |
| 第三方皮肤共存（codex-style / claude-style / archived-sessions / shell-selector / perf-freeze） | 未将当前机器第三方皮肤安装进隔离测试 Profile；不改日常 Profile 配置；安全不挂载逻辑已由 jsdom 集成测试覆盖 |
| 真实宿主 HMR、多窗口实时同步、跨版本升级 | 未执行；同版本重装/回滚与 30 次适配层生命周期已测 |
| 真实宿主冷启动已运行任务、审批/输入/失败/停止、权限拒绝/超时、删除/恢复、改名/拖拽移动、真实断线 stale 截图 | 真实宿主夹具仅驱动了运行→完成、置顶/取消、切换、刷新、折叠/抽屉；相应纯函数/适配层/组件边界由单元与集成测试覆盖，但不冒充真实宿主结果 |
| 原生搜索/筛选/拖拽自动滚动/归档恢复/设置/会话菜单回归、浏览器缩放、hoverless 设备 | 未逐一自动化执行；原生侧栏展开、置顶、卸载后完整性、滚轮隔离已测 |
| 同 origin/home Profile 热切换、`session.list` 静默失败强保证 | 宿主公开 API 限制（无稳定 Profile ID；`SessionListState` 无错误、`refresh()` 不拒绝） |

## 7. 结论

- 核心交付目标（双 Tab 纯会话面板、原生命令同步、运行中/置顶/空态/过期、偏好、诊断隐私、真实 Web 宿主安装/交互/卸载/重装、性能基线）已完成并经真实宿主自动化验证。
- 上表所有 `BLOCKED` 项均保留原因与已完成的分层测试证据，不以未执行项冒充 `PASS`。
- 无 Plan Conflict；新增的 `tests/e2e/harness.ts`、`playwright.config.ts` 与 `docs/evidence/*` 属于 Step 8 允许的「必要 e2e 启动/fixture 脚本」与「验收日志/截图」范围。
