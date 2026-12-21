/** Localized copy for the Session Hub namespace (zh/en only). */

export const NS = 'sessionHub' as const

export const zh = {
  'panel.aria': '会话收纳栏',
  'tablist.aria': '会话分类',
  'tab.running': '运行中',
  'tab.completed': '已完成',
  'tab.pinned': '置顶',
  'list.running.aria': '运行中的会话',
  'list.completed.aria': '今天已完成的会话',
  'list.pinned.aria': '置顶会话',
  'empty.running': '暂无运行中的会话',
  'empty.completed': '今天暂无已完成的会话',
  'empty.pinned': '暂无置顶会话',
  'state.loading': '正在加载会话…',
  'state.stale': '连接中断，状态可能过期',
  'state.runningUnavailable': '运行状态暂不可用',
  'state.completedUnavailable': '完成记录暂不可用',
  'state.pinnedUnavailable': '置顶状态暂不可用',
  'state.error': '会话列表暂不可用',
  'status.running': '运行中',
  'status.completed': '已完成',
  'status.waitingApproval': '等待审批',
  'status.planReview': '计划待审',
  'status.waitingAnswer': '等待回答',
  'status.waiting': '等待操作',
  'status.unread': '未读',
  'status.failed': '失败',
  'status.idle': '空闲',
  'status.syncing': '状态同步中',
  'status.unavailable': '状态不可用',
  'session.untitled': '未命名',
  'action.pin': '置顶会话',
  'action.unpin': '取消置顶',
  'action.pinned': '已置顶',
  'error.openFailed': '无法打开该会话',
  'error.pinFailed': '置顶操作失败，请重试',
  'error.unpinFailed': '取消置顶失败，请重试',
} as const

export type SessionHubLocaleKey = keyof typeof zh

export const en: Record<SessionHubLocaleKey, string> = {
  'panel.aria': 'Session hub',
  'tablist.aria': 'Session categories',
  'tab.running': 'Running',
  'tab.completed': 'Completed',
  'tab.pinned': 'Pinned',
  'list.running.aria': 'Running sessions',
  'list.completed.aria': 'Sessions completed today',
  'list.pinned.aria': 'Pinned sessions',
  'empty.running': 'No running sessions',
  'empty.completed': 'No sessions completed today',
  'empty.pinned': 'No pinned sessions',
  'state.loading': 'Loading sessions…',
  'state.stale': 'Connection interrupted; status may be stale',
  'state.runningUnavailable': 'Running status is unavailable',
  'state.completedUnavailable': 'Completion history is unavailable',
  'state.pinnedUnavailable': 'Pinned status is unavailable',
  'state.error': 'Session list is unavailable',
  'status.running': 'Running',
  'status.completed': 'Completed',
  'status.waitingApproval': 'Waiting for approval',
  'status.planReview': 'Plan awaiting review',
  'status.waitingAnswer': 'Waiting for an answer',
  'status.waiting': 'Waiting for action',
  'status.unread': 'Unread',
  'status.failed': 'Failed',
  'status.idle': 'Idle',
  'status.syncing': 'Status syncing',
  'status.unavailable': 'Status unavailable',
  'session.untitled': 'Untitled',
  'action.pin': 'Pin session',
  'action.unpin': 'Unpin session',
  'action.pinned': 'Pinned',
  'error.openFailed': 'Could not open this session',
  'error.pinFailed': 'Could not pin the session. Try again.',
  'error.unpinFailed': 'Could not unpin the session. Try again.',
}

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Session Hub panel copy. */
    sessionHub: SessionHubLocaleKey
  }
}
