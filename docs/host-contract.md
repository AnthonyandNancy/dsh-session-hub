# DSH Session Hub Host Contract

> Gate 0 evidence for the target host used by this implementation plan.

## Target Versions

- Desktop runtime: `@deepseek-ai/dsh-desktop-runtime@0.3.0-rc.3`
- Core package: `@deepseek-ai/dsh@0.3.0-rc.3`
- Client UI packages: `@deepseek-ai/dsh-client-ui-*@0.3.0-rc.3`
- Shared React provider: `@deepseek-ai/dsh-client-ui-react@0.3.0-rc.3`
- Host React/ReactDOM version: `19.3.1`
- Host-provided `@tanstack/react-virtual`: `3.14.10`
- Cordis: `4.2.1` (official package peer range `~4.2.1`)
- Installed package location on the investigated workstation: `D:/Program Files/DeepSeekHarness/resources/app.asar`
- Installed profile: `desktop` (`C:/Users/guojl/.dsh/profiles/desktop`)
- Source commit hash: not exposed by the installed asar runtime; must not be claimed. The package version `0.3.0-rc.3` is authoritative for this plan.

Local `dsh-ref-0.2.2` source is `0.2.2-rc.1` and is not the target contract.

## Verified Public APIs

### Sessions

- `ISessions.list: ObservableSnapshot<SessionListState>`
- `SessionListState { ids, byId, phase: 'pending' | 'ready', projectionsBySession }`
- `ids` is Host-list membership; `byId` may additionally include retained subagent fallback rows.
- `SessionSummary` fields used: `id`, `title?`, `displayTitle`, `origin?`, `blank`, `running`, `updatedAt`, `formatStatus?`, `retainedBy`.
- `ISessions.refresh(): Promise<void>` joins the single-flight list refresh.
- Limitation: `SessionListState` does not expose the underlying manager `state`/`error`, and `refresh()` still resolves when `session.list` fails.

### Workspaces and native pin state

- `IWorkspaces.list: ObservableSnapshot<WorkspaceSnapshot>`
- `WorkspaceSnapshot { items, archivedSessionIds, pinnedSessionIds, state, phase, error }`
- `pinnedSessionIds` is registry-global and ordered most recently pinned first.
- `archivedSessionIds` is the complete archive set.
- `state: 'idle' | 'loading' | 'error'`, `phase: 'pending' | 'ready'`.
- `WorkspaceView` contains workspace labels/paths/membership, but the Session Hub model must not use or expose them.

### Session status

- Optional client service: `ctx.uiSession.sessionStatus` (`UiSessionStatus`, a `HostObservable<SessionStatusSnapshot>`).
- `SessionStatus { running: boolean | undefined, pendingInteraction: SessionPendingInteraction | undefined, completionUnread: boolean, completionFailed: boolean }`.
- `SessionStatusSnapshot` is `ReadonlyMap<SessionId, SessionStatus>`.
- Missing status service means the Running tab is unavailable; confirmed Pin rows remain usable.
- No run-start timestamp is exposed.

### Selection, opening and pinning

- Current main-view session: a `sessions.list.byId` row with `retainedBy.mainView > 0`; native helper `currentRowSessionId` walks `parentId` for `origin` `subagent`/`side` to the ordinary ancestor.
- `ctx.uiWorkspace.openSession(sessionId)` is synchronous `void`: it retains `mainView`, updates selection, and calls `ctx.layout.selectPanel(null)`. Sync throws on unknown targets; async history-open failures are not returned.
- `ctx.uiWorkspace.pinSession(id)` / `unpinSession(id)` return Promises and delegate to `ctx.workspaces.*`. `pinSession` also updates the native Workspace browser's saved order.
- All three commands take `sessionId`; no workspace id is needed in the Session Hub model or adapter.

### Connection and optional service access

- `ctx.connection.state: HostObservable<'connected' | 'connecting' | 'disconnected' | undefined>`.
- `ctx.connection.generation: HostObservable<{ id, host: { home } } | undefined>`.
- No stable Host, Profile, or principal identifier is exposed to client plugins.
- Cordis `ctx.get(name)` reads a service without an inject requirement; dotted service names such as `uiSession.sessionStatus` and `remote.pluginEvents` are used by installed packages.

## Sidebar DOM and Slot Contract

- `SidebarRoot` renders global panel navigation (including More) inside `.scrollArea[data-sidebar-scrollport]`, then `.regionArea`, then the single `sidebar.workspaces` slot.
- The renderer wraps every slot in a layout-neutral `[data-slot="<key>"]` anchor (`display: contents`).
- Target injection point: unique `[data-slot="sidebar.workspaces"]` inside the single expanded `[data-sidebar-scrollport]`, with `outlet.parentElement.parentElement === scrollport`.
- Insert a namespaced sibling before the outlet; do not shadow or replace `sidebar.workspaces`.
- `ui-sidebar/src/client/scroll-handoff.ts` attaches a native bubble `wheel` listener to `.scrollArea`; nested plugin scroll areas must stop native wheel propagation and use `overscroll-behavior: contain`.

## Client Module Contract

- Package manifest must declare `dsh.bundle.patch` and `dsh.client.platform: 'web'` plus client inject package rows.
- Browser bundle must register via:

```js
window.__ModuleLoader__.load({ id: "dsh-session-hub", factory: (require) => { /* ... */ } })
```

- Runtime value imports that must remain shared module-table requests: `react`, `react/jsx-runtime`, `react-dom`, `@deepseek-ai/dsh-client-ui-primitives/client`, `@deepseek-ai/dsh-client-ui-slots/client`, and `@deepseek-ai/dsh-client-store` when used.
- Official packages compile CSS Modules into loader `meta` stylesheets using the host's internal build preset; external plugins do not have a verified public CSS-module build preset. This plugin uses one lifecycle-managed, prefix-scoped `<style>` element instead.

## Verified Primitive Contracts

- `Tooltip` supports `label`, `onlyWhenClipped`, `portal`, `delayMs`, etc.; children must be one anchor element.
- `StateDot` accepts `done | warning | ongoing | error | idle`, renders `aria-hidden`, and must be paired with accessible text.
- Pin icons available: `IconPinOutlineRegular`, `IconPinFillRegular`.

## Differences, Gaps, and Blockers vs V1.1

1. Open session is synchronous; async history failures cannot be surfaced by the plugin.
2. Pinned order is already global; title/ID fallback sorting is only a defensive path.
3. No run-start timestamp; use generation-local observed running entry time and stable ID fallback for baseline rows.
4. No stable Profile/principal identity; preferences are origin/local-user scoped. Distinct `origin + host.home` fingerprints clear old data immediately, but same-origin/same-home profile hot switches are indistinguishable.
5. `SessionListState` lacks error state and `refresh()` resolves on list pull failure; strict post-reconnect accuracy under a silent list failure is a host API blocker, not something this plugin may solve via private APIs or competing list RPCs.
6. `origin: 'side'` sessions are excluded alongside subagents to match native `sessionVisible` and V1.1's "ordinary sessions" wording; this is recorded for acceptance.
7. Native row untitled fallback is localized "未命名 / Untitled"; `SessionSummary.displayTitle` (which may use a `cwd` basename) must not be shown.

## Current Profile Plugins Relevant to Coexistence

- `@anthony/dsh-codex-style@0.6.0` (shadows `sidebar.workspaces` with lower priority and manipulates sidebar DOM via portals)
- `dsh-claude-style@0.23.4` / `dsh-claude-style-lite` (DOM/style rewriting of sidebar)
- `dsh-plugin-archived-sessions@0.2.0`
- `dsh-shell-selector@0.2.6`
- `dsh-perf-freeze@0.3.0`

Installation/lifecycle verification must run only in an isolated test profile; no production profile or third-party configuration may be modified.

## Install Command (verified in isolated profile)

The target DSH CLI is available through `pnpm dlx @deepseek-ai/dsh@0.3.0-rc.3` and was executed against a temporary isolated `DSH_HOME` (never the production `desktop` profile):

```bash
DSH_HOME=<isolated-home> pnpm dlx @deepseek-ai/dsh@0.3.0-rc.3 web --help
DSH_HOME=<isolated-home> pnpm dlx @deepseek-ai/dsh@0.3.0-rc.3 plugin --profile web add <absolute-path-or-tgz>
DSH_HOME=<isolated-home> pnpm dlx @deepseek-ai/dsh@0.3.0-rc.3 web --no-open --host 127.0.0.1 --port 0
```

The plugin manager appends `dsh-session-hub` to `dsh.profile.bundles` and records the local tarball dependency. Removing with `plugin --profile web remove dsh-session-hub` removes both. See `docs/acceptance.md` and `docs/evidence/uninstall-reinstall.txt` for executed evidence.

## Step 8 Real Host Verification (Web)

### Runtime and environment

- Runtime: DSH Web `0.3.0-rc.3` from the published CLI package; host commit hash is not exposed by the package (do not claim one).
- Node: `v24.19.0`. The package declares engine `^24.22.3 || >=26.13.1`, so pnpm prints an engine warning; the isolated Web host still booted, loaded the plugin, and passed the real-browser suite.
- OS/browser: Windows `10.0.26100`, Chromium 1234 via Playwright 1.66.1 explicit executable, viewport 1280×820 and 760×600, DPR 1.
- Isolated `DSH_HOME`: temporary directory per E2E run; synthetic Host session logs/projection caches and local loopback fake model provider only; cleanup after each run. No production profile was used.

### Confirmed on the real host

- `lib/client.js` is served in the host plugin bundle and `window.__ModuleLoader__.load` registers `dsh-session-hub`; runtime requires are limited to `react`, `react/jsx-runtime`, `react-dom`, and `@deepseek-ai/dsh-client-ui-primitives/client`.
- `[data-dsh-session-hub-host]` is inserted once, immediately before `[data-slot="sidebar.workspaces"]` inside the unique sidebar scroll viewport. Measured at 1280×820 with synthetic data: More nav bottom `222px`, panel `232–302px`, native workspace header top `302px`; host/panel count 1.
- The fresh isolated profile's connection generation became ready after roughly 10–12 seconds (the host logged a transient `[connection] generation is still not ready after 3000ms` warning). During that window the plugin kept the loading state and did not fabricate an empty list; once ready it showed `运行中 0 / 置顶 3` and seeded rows.
- Real host interactions verified: dual-tab counts and keyboard switching; duplicate-title rows preserved; untitled fallback localized; archived and blank sessions excluded; no workspace/project/path text in the panel; long-title ellipsis + Tooltip; dark/narrow responsive drawer; collapse/expand removes/restores the single host node; scroll wheel over the 100-row pinned list scrolls only the list (`sidebarScrollTop` unchanged); plugin unpin and native pin stay synchronized in both directions; open-by-ID updates `aria-current`; tab preference persists in localStorage across reload; running session appears while the fake model is streaming, remains running after pinning (overlap) and after switching main view, then disappears on completion; focus moves to the next row primary button and finally back to the pinned tab as rows are removed/emptied.
- Install → remove → reinstall on an isolated profile: removal drops the bundle from `dsh.profile.bundles` and removes all host/style nodes while the native sidebar and Host data remain; reinstall restores one panel and seeded pinned rows. `storages/workspace.json` SHA-256 stayed unchanged across the clean remove/add cycle (see `docs/evidence/uninstall-reinstall.txt`).

### Native/fixture observations

- A fresh profile shows native first-run dialogs ("预览版说明" / "开始使用"); the E2E helper dismisses them before interacting. They are native host UI, not plugin UI.
- A full page reload can make the native `SidebarSessionView.dispose` log `Sidebar Session opening failed: Error: Session reference ... is released` for the auto-created blank session. The stack is inside host modules (`@deepseek-ai/dsh-client-ui-workspace`), outside the plugin bundle. E2E still fails on any uncaught `pageerror` and filters only this known host message.
- Synthetic cold sessions use header-only `.zstd` logs/projection caches. Opening one and then reconnecting can expose a native/Host fixture nuance where a newly created or synthetic session is absent from a later connection's session list while its ID remains in the native pin set. The plugin correctly implements pinned = native pin set ∩ eligible sessions and hides unresolved IDs; the E2E empty-state check accounts for unresolved IDs rather than assuming the Host pin array empties.

### Confirmed limitations / blocked items

| Area | Result |
| ---- | ------ |
| `openSession` async history errors | Confirmed sync `void`; plugin still only sees sync failure |
| No run-start timestamp | Confirmed; generation-local observation + ID fallback retained |
| Same-origin/home profile hot switch | Confirmed no public stable profile/principal ID; remains a host API blocker |
| Silent `session.list` refresh failure | Confirmed `refresh()` resolves without list error state; strict guarantee remains blocked |
| 100 concurrently running live agents snapshot→UI P95 | `BLOCKED`: isolated fixture provides one live fake-model turn at a time, not 100 live agents; tab-switch P95 on 1000 sessions/100 pinned/100 workspaces measured at 34.1–34.5 ms across real-host runs |
| Desktop (Electron) runtime | `BLOCKED`: only the isolated Web runtime was verified in this environment |
| Third-party sidebar skins (codex-style / claude-style / archived-sessions / shell-selector / perf-freeze) | `BLOCKED`: not installed into the isolated test profile; no production plugin configuration was modified |

### Third-party compatibility matrix (current status)

| Plugin | Isolated real-host coexistence | Notes |
| ------ | ------------------------------ | ----- |
| `@anthony/dsh-codex-style` | BLOCKED | Not executed in isolated profile; safe no-mount/diagnostic behavior covered by jsdom mount tests |
| `dsh-claude-style` / `dsh-claude-style-lite` | BLOCKED | Not executed in isolated profile |
| `dsh-plugin-archived-sessions` | BLOCKED | Not executed; archived exclusion verified with native seeded data |
| `dsh-shell-selector` | BLOCKED | Not executed |
| `dsh-perf-freeze` | BLOCKED | Not executed |
