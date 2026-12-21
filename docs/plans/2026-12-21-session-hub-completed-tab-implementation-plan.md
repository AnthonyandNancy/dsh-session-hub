# Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
>
> 本文件把已确认的 Mini Plan 展开为可执行步骤。Phase 2 获批前不得修改实现代码。

## 1. Goal

**目标：** 在 Session Hub 的“运行中”旁新增“已完成”，只列出符合基础资格、最近一次成功完成发生在今天的普通会话，按宿主持久化的完成时间从新到旧排列。后续运行不抹去今天已经发生的成功完成事实。

**Architecture：** 由插件宿主入口向 DSH 注册一个只保存最近成功完成时间 `completedAt` 的会话投影；宿主仅在正常 `turn/end` 时写入 `event.time`，客户端经现有列表/控制流读取。缺失的冷缓存通过现有 `sessions.refreshProjections()` 由适配器单飞补齐；客户端只做本地自然日过滤和对今日完成子集排序。

**Tech Stack：** TypeScript 6、React 19、Cordis 4、DSH `0.3.0-rc.3` 的 `sessionProjections` 与公开客户端 `ISessions.refreshProjections()` 契约、Zod 4、Node test runner、jsdom、Playwright。

**成功标准：**

+ 三 Tab 顺序为“运行中、已完成、置顶”，计数等于各自实际行数。
+ 今天成功完成的会话实时进入“已完成”；跨日自动移出；再次运行或失败不抹去之前成功完成的记录，同日再次成功则以新时间更新排序。
+ 完成时间只来自持久化事件的 `turn/end.time`，不使用 `updatedAt`、未读状态或首次观察到退出的时间。
+ 插件正常启用期间，刷新页面、重新打开页面、同 Host 多客户端、从冷日志补齐后结果一致；缓存未覆盖或投影失败时显示不可用，不伪造 0。插件被停用期间产生的缓存过期风险单列，不隐混为已解决。
+ 日常路径无新增轮询、无逐 token 广播；每个提交事件只做 O(1) 分支，客户端只排序今天的 K 条记录。
+ 现有打开、置顶、归档、焦点恢复、键盘、亮暗主题、连接 stale 与跨域清理行为不回归。

**不包含：**

+ 不增加任务实体、按回合拆成多行、Todo 工具事项、失败/中止任务的独立历史或完成详情页。
+ 不修改 DSH 核心源码、原生侧栏行、工作区树、置顶/归档规则、通知中心或全局搜索。
+ 不在浏览器 localStorage/IndexedDB 保存会话 ID、标题或完成记录，不新增插件数据库、服务器、HTTP 端点或后台轮询器。
+ 不实现任意历史日期查询、分页、跨 Host 聚合或手动标记完成。

**已采用的产品口径（执行前随计划一并确认）：**

+ “任务”指 Session Hub 当前展示的普通会话；每个会话最多一行，显示其最近一次成功完成时间。同一会话同日多次成功只保留最新时间并移动一次行，不拆成多个任务。
+ 只有 `reason.kind === 'completed'` 是“已完成”；`error`、`aborted`、`blocked`、`max-tokens`、`interrupted`、`forked` 等不算。
+ “今天”取查看端浏览器本地自然日 `[本地零点, 下一本地零点)`；完成时间取宿主事件时间。
+ 已完成是历史事实，不因后续开始新回合、失败、中止、等待而删除；因此同一会话可以同时出现在“运行中”和“已完成”，也可与“置顶”重叠。打开、已读、置顶不改变完成事实。
+ 沿用 `selectEligible`：不可访问、不可导航、空白、子智能体、侧边、归档会话不展示。

**对 Mini Plan 的实现收敛：** 宿主后台补算冷日志没有向已连接客户端通知“某条冷缓存现在可用”的公共事件；为避免新增自定义 RPC/信号服务，缺失投影统一走客户端已经暴露的 `ISessions.refreshProjections(id)`。适配器一次只请求一条，成功后现有控制流/列表流会自然更新；该机制只补缺失/损坏的投影值，不对已存在的值做周期重验。宿主投影缓存已记录的停用期间过期限制见风险，不能宣称本策略能发现无缺失标记的旧值。若真实宿主验证发现该接口不能写入对应冷缓存，应暂停并按规则提交 Plan Adjustment，不能改用定时刷新掩盖。

---

## 2. Current Understanding

### 当前实现

+ [host-adapter.ts](D:/code/ai/dsh-session-hub/src/adapters/host-adapter.ts) 是唯一 Host 订阅和命令边界，订阅 `sessions.list`、`workspaces.list`、连接状态/代际，并可由 [client.ts](D:/code/ai/dsh-session-hub/src/client.ts) 附加 `uiSession.sessionStatus`。
+ `recomputeNow()` 从状态表派生 `runningIds`，`advanceActivityObservation()` 记录连接代内的进入时间；`projectRawSessions()` 生成标题、origin、状态等 `RawSessionInput`；`buildHubSnapshot()` 投影为 `HubSession[]`；`stabiliseSnapshot()` 尽量复用旧行；`selectHubView()` 派生 running/pinned。
+ [SessionHubPanel.tsx](D:/code/ai/dsh-session-hub/src/components/SessionHubPanel.tsx) 用 `useSyncExternalStore` 消费适配器和偏好；[SessionTabs.tsx](D:/code/ai/dsh-session-hub/src/components/SessionTabs.tsx) 和样式目前都假设只有两个 Tab；[SessionList.tsx](D:/code/ai/dsh-session-hub/src/components/SessionList.tsx) 已具备按 ID 复用行、滚轮隔离、移除后焦点恢复；[SessionRow.tsx](D:/code/ai/dsh-session-hub/src/components/SessionRow.tsx) 已统一渲染状态、打开与图钉。
+ `SessionSummary.updatedAt` 是创建/最后用户消息时间，不是完成时间。`completionUnread`/`completionFailed` 是阅读提醒，可被阅读、焦点和可见性清除，不能决定成员。
+ DSH `SessionEvent<'turn/end'>` 含 `time` 与 `data.reason.kind`；宿主 `sessionProjections` 已负责逐事件同步折叠、引用比较、持久化检查点、摘要字段与实时控制帧。现有 `subagentTiming.lastTurnEndedAt` 只适用于带描述符的子会话，不能直接复用其状态。
+ 投影键必须由宿主入口注册，且需要显式 schema/version。冷列表只读取已有投影缓存；新键在既有会话的旧缓存中不存在。`sessions.refreshProjections(id)` 可显式读取精确投影并触发缓存更新，完成后客户端投影 store 会更新列表摘要。

### 数据流 / 调用链（目标）

```text
Session 提交 turn/start 或 turn/end
  -> sessionHubCompletion 纯折叠（O(1)）
  -> Host 控制帧 / 冷投影缓存
  -> ISessions.list 的 projectionValues.sessionHubCompletion
  -> host-adapter: RawSessionInput.completion -> HubSession.completedAt
  -> Panel: localDayRange(now) + selectHubView(snapshot, day)
  -> completed = eligible.filter(valid/not active/in [start,end)).sort(desc, id tie)
  -> 第三个 tabpanel -> 复用 SessionList / SessionRow -> 原生 open/pin 命令
```

### 已确认影响范围

直接改动限于插件自身：投影契约与宿主定义、插件入口与依赖、纯模型/本地日工具、Host 适配器、偏好/文案/三 Tab 组件与 CSS、对应测试和文档。无需改 DSH 核心、挂载适配器、原生工作区/置顶/归档逻辑或宿主状态服务。

---

## 3. Implementation Steps

### Step 1: 定义完成投影契约与纯折叠

#### Target

+ 新增 `src/completion-contract.ts`：投影键、可共享的运行期类型守卫、`SessionProjectionMap` 声明合并。
+ 新增 `src/host/completion-projection.ts`：Zod schema 与 `ProjectionDefinition`。
+ 新增 `tests/unit/completion-projection.test.ts`。

#### Current Behavior

仓库没有完成投影；宿主入口为空。现有子智能体 timing 投影不适用于普通会话。

#### Change

先写会因模块不存在而失败的单测，再新增共享契约：

```ts
export const SESSION_HUB_COMPLETION_KEY = 'sessionHubCompletion' as const

export interface SessionHubCompletion {
  readonly completedAt: number | null
}

declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionMap {
    sessionHubCompletion: SessionHubCompletion
  }
}

export function isSessionHubCompletion(value: unknown): value is SessionHubCompletion {
  if (typeof value !== 'object' || value === null) return false
  const keys = Object.keys(value)
  if (keys.length !== 1 || keys[0] !== 'completedAt') return false
  const completedAt = (value as { completedAt?: unknown }).completedAt
  return completedAt === null
    || (typeof completedAt === 'number' && Number.isSafeInteger(completedAt) && completedAt >= 0)
}
```

新增纯折叠；`EMPTY` 在模块内固定引用，非边界事件必须返回原引用：

```ts
const completionSchema = z.object({
  completedAt: z.number().int().nonnegative().nullable(),
}).strict()

const EMPTY: SessionHubCompletion = Object.freeze({ completedAt: null })

export const sessionHubCompletionProjection = {
  key: SESSION_HUB_COMPLETION_KEY,
  stateSchema: completionSchema,
  stateVersion: 1,
  init: () => EMPTY,
  apply: (state, event) => {
    if (event.type !== 'turn/end' || event.data.reason.kind !== 'completed') return state
    return state.completedAt === event.time ? state : { completedAt: event.time }
  },
  wire: { viewSchema: completionSchema, view: state => state },
} satisfies ProjectionDefinition<typeof SESSION_HUB_COMPLETION_KEY, SessionHubCompletion>
```

测试覆盖：初值为 `null`；握手、流式/消息等无关事件保持同引用；正常结束写入准确 `event.time`；后续正常结束覆盖为新时间；后续 `turn/start` 及所有非 `completed` 结束原因都保持原引用、不抹掉先前成功；非法 schema 拒绝负数、小数、缺字段、额外字段；两次同值正常结束保持引用。

#### Reason

把“何时成功完成”作为只由正常结束事件产生的事实固化在提交点：开始新任务、失败或停止都不能撤销已经完成的记录，同时避免每个客户端各自猜测。

#### Risk

把 `turn/start` 或失败结束用来清空，会漏掉今天已经完成、随后又继续运行或失败的会话；把任何 `turn/end` 都算完成则会把从未成功完成的任务误报为成功。允许两 Tab 重叠是有意的历史语义。对象值每次新建会造成每个无关事件都触发广播；必须用 `satisfies` 保留宿主类型检查，不能改成无校验 `any`。

#### Verification

- [ ] `pnpm test:unit` 中新增投影用例先 RED 后 GREEN。
- [ ] 断言无关事件、`turn/start` 和非成功 `turn/end` 均 `assert.equal(next, state)`；只有正常成功边界产生新状态。
- [ ] `completionSchema.parse` 对损坏缓存值抛错，接受 `null` 与非负整数。

### Step 2: 宿主入口注册并补齐运行时依赖

#### Target

+ 修改 `src/index.ts` 的导出 `inject` / `apply`。
+ 修改 `package.json` 与 `pnpm-lock.yaml`：增加 `zod@4.6.6` 运行时依赖及 `@deepseek-ai/dsh-session-projection@0.3.0-rc.3` 类型开发依赖。
+ 验证 `lib/index.js` 产物；不改 `tsdown.config.ts` 现有 host/client 分面结构。

#### Current Behavior

`src/index.ts` 只有空 `apply()`；包没有自己的直接 Zod 依赖，新投影类型包也未在本包清单中声明。

#### Change

通过包管理器写入依赖，再改为 Cordis 异步函数插件；注册归属当前插件的 fiber，由宿主生命周期自动释放：

```ts
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-session-projection'
import { sessionHubCompletionProjection } from './host/completion-projection.ts'

export const inject = ['sessionProjections']

export async function apply(ctx: Context): Promise<void> {
  await ctx.sessionProjections.register(sessionHubCompletionProjection)
}
```

不添加自己的 `session/event` 监听、Host 存储或 RPC。`wire.summary` 保持默认 `true`，因为列表行必须随摘要得到该值；只有折叠输出改变时宿主才发布控制帧。

#### Reason

宿主入口是投影键的唯一所有者；异步 `apply` 必须等待注册完成并返回 `void`，避免把 Cordis thenable 当 effect 返回。

#### Risk

若把 Zod 仅留作开发依赖，打包/安装后宿主无法加载；若在异步插件中 `return register(...)`，Cordis 可能判为无效 effect。插件重复加载同一键必须共享同版定义或由生命周期释放，测试需真实卸载/重装。

#### Verification

- [ ] `pnpm build:host` 成功，`lib/index.js` 导出可调用的 `inject` 与 `apply`，无未解析的裸模块导入。
- [ ] 在隔离 Profile 安装 tarball 后，真实宿主不报投影注册错误，其他投影/Tab 正常。
- [ ] 插件卸载后不再参与宿主事件驱动，重新启用后恢复。

### Step 3: 提供可测试的本地自然日边界

#### Target

+ 新增 `src/model/local-day.ts`：`LocalDayRange`、`localDayRange(now)`。
+ 新增 `tests/unit/local-day.test.ts`。
+ 后续在 `SessionHubPanel.tsx` 内使用单次午夜定时器，不把时间放进宿主投影或偏好。

#### Current Behavior

插件只按当前连接代内存时间排序 Running；没有日历日计算或午夜刷新。

#### Change

用本地 `Date` 构造器而非固定 `86_400_000`，使 23/25 小时夏令时日与月末/年末自然滚动：

```ts
export interface LocalDayRange {
export interface LocalDayRange {
  readonly start: number
  readonly end: number
}

export function localDayRange(now: number): LocalDayRange {
  const date = new Date(now)
  return {
    start: new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime(),
    end: new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime(),
  }
}
```

面板只保留一个可清理的单次 `setTimeout` 指向 `day.end`，到点更新 `day` 并重排下一次；`visibilitychange`（仅为 visible）和 `focus` 立即重算并重排。依赖为空且卸载时清除 timer/监听器。`Date.now()` 只决定 UI 的今日边界，不参与宿主完成事实写入。

#### Reason

“今天”是查看端相对时间；宿主事件时间是绝对毫秒。固定 24 小时或 UTC 会在非零时区、DST、跨月时错分。

#### Risk

隐藏页计时器会被浏览器限频，不能只依赖精确准点；系统时钟/时区在运行中改变时 focus/visibility 必须校正。每次无关渲染不能重建定时器；一天最多一次计划唤醒，不是轮询。

#### Verification

- [ ] 固定本地时间断言零点属于当天、下一零点属于次日；构造跨月、跨年、闰年样本。
- [ ] 在支持 `process.env.TZ` 的子进程中分别验证春季 23 小时、秋季 25 小时日 `end - start`。
- [ ] 浏览器模拟/真实页面推进到次日零点，在没有新 Host 事件时计数和行自动消失；恢复可见立即校正。
- [ ] 多次挂载/卸载后无残留 timer 或 window/document 监听。

### Step 4: 扩展纯模型与今日完成选择器

#### Target

+ 修改 `src/model/types.ts`、`src/model/session-hub-model.ts`、`src/model/selectors.ts`。
+ 修改 `tests/unit/session-hub-model.test.ts`、`tests/unit/selectors.test.ts`。

#### Current Behavior

`HubSession` 只有活动观察时间；`HubSnapshot/View` 只有 running/pinned；`selectHubView(snapshot)` 不接收查看时间。

#### Change

+ `RawSessionInput` 增加可选 `completion?: SessionHubCompletion`；`HubSession` 增加可选 `completedAt?: number`（仅当投影为有效数字时写入）。
+ `BuildHubSnapshotInput` 增加 `completedAvailable: boolean`；`HubSnapshot` / `HubView` 增加 `completedAvailable` 与 `completed: readonly HubSession[]`；`EMPTY_SNAPSHOT` 为 false。
+ `buildHubSnapshot` 原样保留 `completedAt`，不触碰 `activityObservedAt`、`unread`、`failed`。
+ `selectHubView(snapshot, day: LocalDayRange)` 只在 `completedAvailable` 为 true 时调用 `selectCompleted(eligible, day)`。
+ `selectCompleted` 只过滤 `completedAt` 位于 `[day.start, day.end)` 的行，不按 `activity`、未读或失败排除；按时间降序，ties 以 ID 升序；不改标题或 pinned 排序。

核心逻辑：

```ts
export function selectCompleted(
  eligible: readonly HubSession[],
  day: LocalDayRange,
): readonly HubSession[] {
  return eligible
    .filter((session) => {
      const at = session.completedAt
      return at !== undefined
        && at >= day.start && at < day.end
    })
    .sort((left, right) => {
      const delta = (right.completedAt as number) - (left.completedAt as number)
      return delta !== 0 ? delta : compareSessionIds(left, right)
    })
}
```

`compareSessionIds` 可提取自现有 ID 比较，Running 比较器语义保持不变。完成列表不读取 `activity` 或 `statusAvailable`，所以正在重跑、等待或状态服务缺失都不影响已发生的持久事实。

#### Reason

完成是已经发生且不可被后续行为撤销的历史事实，不应污染 Running 的观察时间或因阅读、重跑变化；纯选择器便于确定性验证边界和排序。

#### Risk

遗漏 `sameSession` 字段会使实时完成不更新；把 `failed`/`unread` 当成员条件会因阅读而变化；重复会话由 `selectEligible` 去除，不应在完成选择器再排序全部历史。状态源缺失或当前 activity 为 active/waiting，仍可显示已确认完成。不要为了消除 Tab 重叠而删除历史事实。

#### Verification

- [ ] 新模型单测覆盖有/无 completion、null、去重、归档/internal/blank 排除。
- [ ] 选择器测试覆盖起止边界、昨日/明日、同毫秒 ID tie、标题变化不重排、三层重叠（Running/Completed/Pinned）、运行/等待中仍保留已完成、服务缺失仍可用、不可用时返回空数组。
- [ ] 现有 Running/Pinned 测试保持通过，证明观察时间与原生 pin 顺序未被改写。

### Step 5: 在 Host 适配器传播投影并单飞补齐冷缓存

#### Target

+ 修改 `src/adapters/host-adapter.ts` 的 `HostAdapterDeps.sessions`、`projectRawSessions`、`sameSession`、`sameSnapshot`、`stabiliseSnapshot`、`recomputeNow`、生命周期清理。
+ 修改 `tests/helpers/fake-host.ts`。
+ 修改 `tests/integration/host-adapter.test.ts`、`tests/integration/lifecycle.test.ts`。

#### Current Behavior

`HostAdapterDeps.sessions` 只取 `list`/`refresh`；`projectRawSessions` 不读取 `projectionValues`；`sameSession` 不比较完成时间；适配器不会请求缺失投影。

#### Change

1. 依赖扩为 `Pick<ISessions, 'list' | 'refresh' | 'refreshProjections'>`；FakeHost 增加可注入的 `refreshProjections` 实现与调用计数，现有测试夹具默认成功返回但不自动改数据，需要时显式更新 session list 的 `projectionValues`。
2. `projectRawSessions` 仅从 `row.projectionValues?.[SESSION_HUB_COMPLETION_KEY]` 取值并用 `isSessionHubCompletion` 验证；合法对象（包括 `{completedAt:null}`）放入 `completion`，缺失/损坏不传。
3. `recomputeNow` 对 `displaySessionList.ids` 计算覆盖：Session 已就绪且每个当前可信行都有合法 completion 才 `completedAvailable=true`；从未就绪为 false；stale 时沿用上次已完整可信的列表，切域清空后回到 false。空且已就绪的列表视为覆盖完整。
4. 在 `sameSession` 比较 `completedAt`，`sameSnapshot`/`stabiliseSnapshot` 传递并比较 `completedAvailable`，防止旧行复用吞掉更新。
5. 新增适配器内部单飞队列：仅当 `sessionReady`、有可信列表且存在缺失/非法 completion 时启动一条 `deps.sessions.refreshProjections(rawId)`；启动前记入本轮 attempted，Promise 成功/失败后清 in-flight 并 `scheduleRecompute()`。失败不再自动重试同一代，连接代变化时清 attempted；dispose 后不更新状态。成功由宿主控制流更新 projection store，进而触发现有 list 订阅，不直接把响应挂到 UI。
6. 不把投影值缓存到适配器模块外，不写 localStorage；不新增独立订阅计时器。

关键队列形态：

```ts
function requestMissingCompletions(): void {
  if (completionRefreshActive !== undefined || completionRefreshGeneration !== generationKey) return
  const row = missingCompletionRow(displaySessionList)
  if (row === undefined) return
  const id = String(row)
  completionRefreshAttempted.add(id)
  completionRefreshActive = id
  Promise.resolve()
    .then(() => deps.sessions.refreshProjections(row))
    .catch(() => {
      // 失败不输出会话信息，不自动重试；缺失值继续令 completedAvailable=false。
    })
    .finally(() => {
      if (disposed || completionRefreshGeneration !== generationKey) return
      completionRefreshActive = undefined
      scheduleRecompute()
    })
}
```

不扩展 `src/diagnostics.ts` 的稳定码集合。刷新失败或返回后值仍缺失/非法时，保持 `completedAvailable=false` 让完成 Tab 明确不可用；本轮不重试、不记录 ID/标题/原始异常。该选择固定下来，不在 Coding 时临时增加诊断范围。

#### Reason

现有投影列表字段已经随适配器所订阅的列表变化；显式刷新只用于把旧缓存缺的新键补齐，避免 UI 为每行新建连接或轮询。

#### Risk

无 single-flight/attempted 会重复发请求或无限循环；把 `null` 误判为缺失会不停刷新；只等 `refresh()` 不会获得新键的冷投影。刷新可能读大日志，必须一次一条、不阻塞渲染、不重试风暴，并在卸载/换代时 fence 结果。测试应断言新会话已有投影时请求数为 0。另须注明：宿主规定已释放投影的缓存行可能停止推进；这里只验证值存在且格式合法，无法仅凭该值证明它是最新水位。插件热停用期间继续产生完成的严格正确性不由本队列保证，见风险与自检记录。

#### Verification

- [ ] 集成测试：有合法 number/null 投影时正确映射；缺失时仅请求一次；请求完成并写入 projection 后自动 recompute 且 `completedAvailable` 转 true；重复 invalid 不风暴；卸载/换代不产生旧代通知。
- [ ] 完成投影更新只改目标行，旧行引用稳定性仍成立；title/token 无关更新不改变 completedAt 或顺序。
- [ ] 断开后保留同一域最后可信列表并 stale；换 Host/home 清空完成列表与可用性。
- [ ] 状态服务缺失时完成选择仍可用；pin/archive/open 不修改 completion。

### Step 6: 三 Tab、偏好、文案与完成行呈现

#### Target

+ 修改 `src/preferences.ts`、`src/locale.ts`、`src/components/SessionHubPanel.tsx`、`src/components/SessionTabs.tsx`、`src/components/SessionList.tsx`、`src/components/SessionRow.tsx`、`src/styles.ts`。
+ 修改 `tests/unit/preferences.test.ts`、`tests/e2e/session-hub.spec.ts`。

#### Current Behavior

`TabKey` 仅 `running|pinned`，偏好校验只接受两者；面板计数、渲染和 ARIA 面板只生成两个；Tab 键盘左右在两键间切换；CSS 每键 `max-width:50%`；完成事实没有后行仍可能显示“空闲/未读”。

#### Change

1. `TabKey = 'running' | 'completed' | 'pinned'`，偏好仍只持久化两个键与 `schemaVersion:1`；接受完成值，旧值不变，非法值仍回退 running/内存模式。
2. 中英文案增加：`tab.completed`（已完成/Completed）、`list.completed.aria`、`empty.completed`、`state.completedUnavailable`、`status.completed`（已完成/Completed）；语言键类型由现有 Record 保证完整。
3. 面板使用 `useLocalDay()`，`view = useMemo(() => selectHubView(snapshot, day), [snapshot, day])`；计数规则同现有：不可用 null，loading/error 且空为 null，否则 length。`renderContent('completed')` 先判可用性，再复用 `SessionList`；空、加载、错误沿用 PanelState；操作仍调用现有 open/setPinned。外层 tabpanel 数组按 running/completed/pinned 生成。
4. `SessionTabsProps` 增加 `completedCount`，refs/Record 含三项，文案与计数按 Tab 选择；ArrowRight/ArrowLeft 在三项中循环，Home/End 到首尾，保持 preventDefault/stopPropagation、roving tabIndex、aria-controls/labelledby。运行中保持第一项，完成紧邻其后，置顶第三。
5. `SessionList` 与 `SessionRow` 增加仅影响展示的 `completedView` 布尔属性：Completed 面板传 true，Running/Pinned 传 false。`statusPresentation` 在 `completedView && completedAt !== undefined` 时优先返回 `done` + “已完成”，所以同一会话重跑时在 Running 显示“运行中”、在 Completed 仍显示其已完成历史；默认视图中 waiting/active 仍优先，随后若 `completedAt !== undefined` 返回“已完成”，不让 failed/unread 覆盖成功事实。
6. 删除 Tab 的固定 `max-width:50%` 二选一限制，保留 `min-width:0`、自然收缩、省略规则；不改面板高度/滚动架构。

#### Reason

第三维度必须贯穿类型、持久化、可访问性、布局和行语义，而不是只向 JSX 多 map 一个按钮；复用列表与行避免复制打开/图钉/焦点逻辑。

#### Risk

只改 Tab 数组会漏偏好校验/ARIA/Tab ref 类型；CSS 50% 会挤压最长英文 Completed；按未读显示会让打开后瞬间变成空闲。允许重叠后，同一会话在 Completed 中不能再被通用的 active 优先状态覆盖成“运行中”，因此 tab-specific 展示属性是必要改动而不是重构。午夜批量移除行会触发现有焦点恢复，需确认焦点落到相邻行或完成 Tab，不应抢夺当前对话焦点。

#### Verification

- [ ] 偏好单测：completed 往返、旧 running/pinned 恢复、非法值仍回退、序列化仍仅两个字段、存储异常不阻断。
- [ ] E2E：三标签顺序/计数/默认 running；点击与左右循环/Home/End 都正确；切 Tab 无导航、无 pin 写入。
- [ ] 完成计数为 0 时保留 Tab 并显示专属空态；覆盖不可用/同步中而非伪造 0。
- [ ] 完成行打开、图钉不误触导航、取消/置顶与 Pinned 重叠正确；已读和再次聚焦不移除；开始新回合时 Completed 仍保留历史，Running 同时出现该会话，Completed 内状态仍为“已完成”；再次成功更新时间，失败/中止不清除上次成功。
- [ ] 窄侧栏、760px 抽屉、暗色、英文与 reduced-motion 截图/断言通过，无横向溢出或标题覆盖计数。

### Step 7: 真实宿主、重连、性能与文档收口

#### Target

+ 修改 `tests/e2e/harness.ts`、`tests/e2e/session-hub.spec.ts`、`tests/e2e/perf.spec.ts`。
+ 更新 `README.md`、`docs/host-contract.md`、`docs/acceptance.md`，并在 `docs/dsh-session-hub-implementation-v1.1.md` 顶部添加已被本次需求覆盖的修订说明。

#### Current Behavior

现有真实 E2E 证明运行中完成后从 Running 移除并保留置顶；没有 Completed 断言。性能规格只测 1000 会话/100 pinned 的切换等；文档明确双 Tab、无宿主业务入口、无第三 Tab。

#### Change

+ 扩展现有假模型流程：完成后 `运行中 1→0` 且 `已完成 1`、行标题和“已完成”状态正确；置顶/打开/刷新后仍在。用 Playwright Clock 在 `openHub()` 前固定到本地 `23:59:55`，产生完成后快进到次日 `00:00:05`，断言无新事件时 Completed 清空。再次发送消息时断言 Running=1 且 Completed 仍保留该行并显示“已完成”，第二次正常完成后更新该行时间并保持唯一。
+ 扩展 `harness.ts` 的隔离夹具：除现有种子会话外，写入一个带“今天较早的正常 `turn/end`”但没有新投影缓存行的冷会话，并返回其 ID；不写入任何伪造的 `sessionHubCompletion` 缓存值。真实 E2E 验证它经 `refreshProjections` 补齐后出现在列表第二位。完成后打开同一 Host 的第二个页面上下文，断言同样的完成 ID/顺序；刷新页面以及关闭/重开页面后仍一致。通过浏览器网络记录或适配器测试断言新会话实时路径没有逐行 refresh，冷路径每行最多一次。
+ 性能规格补充大量历史会话与今日完成样本，记录投影折叠/控制帧、snapshot→UI、完成列表排序与三 Tab 切换；记录首次补齐耗时但不混入稳态 P95。新增合成冷完成日志只用于规模/补齐测量并明确标注为合成日志，不冒充真实并发 Agent。遵守现有 ≤200ms / ≤100ms 目标；不能构造的真实并发 Agent 项继续如实标记 BLOCKED，不伪造。
+ 文档记录：新投影键/版本/状态语义、本地日边界、冷补齐策略、可用性降级、三 Tab 与偏好兼容；验收表加入完成主流程、跨日、多客户端、重连、失败原因排除、可访问性、性能证据。V1.1 历史内容保留，以明确修订说明标记最新需求已替代“仅两 Tab/宿主入口无业务状态”等旧约束。

#### Reason

单元测试不能证明真实 DSH 控制流、缓存、打包依赖和 React UI 协同；旧规格若不标明失效会误导后续维护和验收。

#### Risk

E2E 环境/Chromium 或假模型可能有限；不能用 mock 冒充真实结果。性能首次补齐可能受磁盘/日志大小影响，必须透明记录范围；不可将未达到或未执行的指标写成 PASS。

#### Verification

- [ ] 真实宿主 E2E 主流程、自然日快进、重跑重叠、刷新持久化、冷补齐、第二页面上下文同步全部通过。
- [ ] 现有回归用例全部更新后通过；stale/域切换由集成测试提供证据，真实环境做不到的项目明确标注。
- [ ] 性能报告包含稳态与首次补齐分开的原始结果、环境、样本规模和瓶颈；没有新增周期请求/每 token 广播。
- [ ] README/契约/验收与实际实现一致，未保留会误导的“只有两个 Tab”陈述（历史修订段除外）。

### 需求到执行步骤的可追踪性

| 已确认要求 | 计划中的机制 | 执行与证明位置 |
| --- | --- | --- |
| 在“运行中”隔壁新增“已完成” | 顺序固定 Running→Completed→Pinned；第三 tabpanel、计数、空态/不可用、键盘与窄布局 | Step 6；preferences/E2E 验收 |
| 统计今天已完成的任务 | 正常 `turn/end` 持久记录；客户端按查看端本地自然日过滤；后续运行不清除历史；午夜单次唤醒 | Step 1、3、4、6；投影/时区/选择器/Clock 验收 |
| 完成时间从新到旧 | 只用 `event.time`；同日再次成功更新时间；降序、同毫秒 ID 稳定 tie | Step 1、4；排序与重跑 E2E |
| 必须无性能问题 | 宿主增量 O(1) 折叠，仅边界发布；无每 token 广播、客户端无轮询；只排序今日 K 行；首次冷补齐限单飞 | Step 1、2、5、7；控制流断言与独立性能基线 |
| 持久、刷新/多客户端正确 | 宿主投影缓存，经现有列表/控制流分发；不存浏览器 | Step 1、2、5、7；重载与第二页面上下文 |
| 不偏离既有产品/安全/架构边界 | 保持基础资格、打开/置顶/归档命令、隐私、主题/可访问性、连接隔离；只新增派生投影 | Step 2、4、5、6、7；现有回归与文档修订说明 |
| 旧缓存不含新键仍要可用 | `refreshProjections` 对缺失/非法值单飞补齐；覆盖完整前不显示伪计数 | Step 5、7；FakeHost 集成与真实冷日志 |


---

## 4. Changed Files Tracking

> 初始化为计划批准后的目标清单；执行时每实际修改一个文件即更新状态/原因，不把尚未修改的行标为完成。

| File | Action | Reason |
| ---- | ------ | ------ |
| `docs/plans/2026-12-21-session-hub-completed-tab-implementation-plan.md` | Add | 本正式执行计划；仅 Phase 1 已创建 |
| `src/completion-contract.ts` | Add | 完成投影键、共享值类型/守卫与类型表声明 |
| `src/host/completion-projection.ts` | Add | 宿主纯折叠、schema 与版本 |
| `src/model/local-day.ts` | Add | 本地自然日区间纯函数 |
| `src/index.ts` | Modify | 注册宿主完成投影 |
| `package.json` | Modify | 声明实际运行时 schema 依赖与投影类型依赖 |
| `pnpm-lock.yaml` | Modify | 锁定新增直接依赖的解析结果 |
| `src/model/types.ts` | Modify | 独立完成时间、完成列表与可用性类型 |
| `src/model/session-hub-model.ts` | Modify | 把已验证投影写入会话投影 |
| `src/model/selectors.ts` | Modify | 今日完成成员与排序 |
| `src/adapters/host-adapter.ts` | Modify | 投影读取、稳定性比较、单飞冷补齐 |
| `src/preferences.ts` | Modify | 接受 completed 活动 Tab |
| `src/locale.ts` | Modify | 中英文完成文案 |
| `src/components/SessionHubPanel.tsx` | Modify | 本地日计时、第三列表、计数与状态 |
| `src/components/SessionTabs.tsx` | Modify | 三 Tab 顺序、计数、键盘与 ARIA |
| `src/components/SessionList.tsx` | Modify | 向行透传完成视图展示上下文 |
| `src/components/SessionRow.tsx` | Modify | 默认/完成视图的完成行状态语义 |
| `src/styles.ts` | Modify | 移除双 Tab 宽度限制 |
| `tests/helpers/fake-host.ts` | Modify | 支持投影字段与 refreshProjections 夹具 |
| `tests/unit/completion-projection.test.ts` | Add | 纯折叠/schema 测试 |
| `tests/unit/local-day.test.ts` | Add | 自然日及 DST 测试 |
| `tests/unit/session-hub-model.test.ts` | Modify | 投影/去重/可用性测试 |
| `tests/unit/selectors.test.ts` | Modify | 今日成员、排序、重叠测试 |
| `tests/unit/preferences.test.ts` | Modify | 新 Tab 枚举兼容测试 |
| `tests/integration/host-adapter.test.ts` | Modify | 传播、刷新单飞、重连测试 |
| `tests/integration/lifecycle.test.ts` | Modify | 生命周期 fence/无残留测试 |
| `tests/e2e/session-hub.spec.ts` | Modify | 真实宿主完成流程/UI 验收 |
| `tests/e2e/perf.spec.ts` | Modify | 完成列表稳态与首次补齐性能 |
| `tests/e2e/harness.ts` | Modify | 种子冷完成日志、返回 ID 供真实补齐/持久化验证 |
| `README.md` | Modify | 功能、偏好、架构、限制同步 |
| `docs/host-contract.md` | Modify | 新投影/冷补齐/宿主证据同步 |
| `docs/acceptance.md` | Modify | 新需求验收证据与限制 |
| `docs/dsh-session-hub-implementation-v1.1.md` | Modify | 顶部修订说明，不重写历史基线 |

## 5. Verification Checklist

### 主流程

- [ ] 正常完成：Running 自动移除，Completed 实时新增，计数正确，完成时间为 `turn/end.time`。
- [ ] 今日多条完成按时间新到旧；同毫秒稳定；同一会话只出现一次；同日第二次成功只更新时间与位置。
- [ ] 点击完成行打开原会话但不改变 Task 成员；置顶图钉不误触打开，Completed/Pinned 可重叠。
- [ ] 插件正常启用时，页面刷新、重新打开及同 Host 第二页面上下文读取到相同完成事实。
- [ ] 已经完成但新键缓存缺失的冷会话可单飞补齐，补齐后计数与列表变准确。

### 关联流程

- [ ] 再次发送消息时 Completed 保留今日已有成功记录且 Running 同时出现该会话；Completed 行仍显示“已完成”；再次成功更新时间并置顶，失败/中止不抹去、不伪造新的成功时间。
- [ ] 新回合等待审批/回答时在 Running 显示等待语义；若今天已有成功完成，Completed 仍保留历史并显示“已完成”；状态服务缺失不隐藏已确认完成。
- [ ] 取消置顶、打开、已读、清空未读或窗口失焦不影响 Completed。
- [ ] 归档后移出，恢复且仍是当天完成则重现；删除/不可访问不显示。
- [ ] 断线同域保留最后可信并 stale；重连新基线纠正；换域清空旧域投影。
- [ ] 午夜无事件自动更新计数/行；隐藏页恢复立即校正；卸载/挂载无 timer、监听、请求或通知累积。

### 边界情况

- [ ] 本地零点含、次日本地零点不含；跨月/跨年/闰年/DST 23、25 小时日正确。
- [ ] `completedAt` 为 null/缺失/负数/小数/错误对象时不伪造记录，损坏或失败显示不可用。
- [ ] 长标题、重复标题、空标题、无工作区普通会话、归档/子代理/侧边/空白过滤保持现有口径。
- [ ] 英文最长 Tab 与计数在窄侧栏/抽屉不重叠；标签文本可完整辨认且不挤出容器；键盘循环/Home/End/焦点恢复正确。
- [ ] 高频 token/消息及非成功回合边界不触发新投影广播；每次正常成功边界最多一次控制更新；冷补齐一次一条不重试风暴。

### Test / Build / Lint / Typecheck

- [ ] 分步 TDD：每个新增/修改行为先运行目标测试确认 RED，最小实现后 GREEN，再跑相关完整套件。
- [ ] `pnpm typecheck`：通过，严格/精确可选属性检查无错误。
- [ ] `pnpm lint`：通过，无新禁用项或未处理变量。
- [ ] `pnpm test:unit`、`pnpm test:integration`、`pnpm test`：全部通过。
- [ ] `pnpm test:e2e`：在隔离临时 DSH_HOME 通过；未执行/环境阻塞项如实记录。
- [ ] `pnpm build`、`pnpm pack:check`：通过；打包产物包含可运行 host 端投影并能在隔离 Profile 加载。
- [ ] 最终逐项核对原始 Mini Plan 与本文档 Changed Files，只保留完成目标所需的修改。

## Execution Log

尚未开始 Coding，等待 Phase 2 明确批准。获批后按 Step 1–7 顺序执行；每完成一个 Step，在此记录 Modified、Changes、Reason、Verification，并同步更新 Changed Files Tracking。若发现影响范围扩大、接口不可用或原计划不准确，先暂停并提交 Plan Adjustment，等待确认后再继续。

## Phase 2 Plan Review（文档自检修订）

自检对照了新需求和 [V1.1 需求基线](D:/code/ai/dsh-session-hub/docs/dsh-session-hub-implementation-v1.1.md)，并重新核对了 DSH `SessionEvent`、`sessionProjections`、`session-projection-cache` 契约与当前插件代码。结论：在“插件正常启用”的边界内方案成立，且是插件内能满足持久化、实时性、性能的最小范围；以下问题已在批准前修正：

1. **修正历史事实被后续行为抹掉的问题。** 原稿把 `turn/start`/非成功结束设计为清空 `completedAt`，并强制 Completed 与 Running 互斥。这只能回答“最近一轮是否成功”，不能完整统计“今天已完成的任务”：上午完成的会话下午继续追问、重跑或失败，就把今天已完成的记录漏掉。现在投影只在正常结束时写入且不回头清除，选择器不按 activity 排除；同一会话可同时出现在 Running 与 Completed。为保持行语义正确，显式加入 `SessionList/Row` 的完成视图展示上下文，避免复用旧状态优先级把 Completed 行标成运行中。
2. **固定实现选择，消除执行漂移。** 删除“是否新增诊断码由实现时决定”和“仅在夹具需要时修改”的表述：本次不扩大诊断码集合；确定扩展真实 E2E 夹具，写入带成功回合的冷日志而不伪造投影缓存，并确定用 Playwright Clock 验证午夜、用第二页面上下文验证跨客户端。
3. **限定性能与正确性的证明边界。** 日常增量来自宿主事件驱动，组件不轮询；冷缓存只补缺失/损坏值，每次连接代一次一条且失败不自动重试。DSH 明确说明已释放投影的旧缓存行可能停在旧水位，而客户端摘要不提供可证明新鲜度的水位；因此不能从“字段存在且格式合法”推导“热停用期间也绝对最新”。本计划不偷偷加入每页全量重算来掩盖它，而是在风险中保留该宿主限制；若验收要求覆盖热停用窗口，应提交 Plan Adjustment 增加宿主侧水位/重建能力后再 Coding。
4. **保留原方案边界。** 新需求只取代 V1.1 中“仅两 Tab”“宿主入口无派生业务状态”“偏好只有两值”的旧约束；既有资格过滤、原生打开/置顶/归档、隐私、可访问性、连接代际隔离和性能目标仍须保持。没有引入新任务实体、历史数据库、轮询器、Host RPC 或浏览器完成记录。
