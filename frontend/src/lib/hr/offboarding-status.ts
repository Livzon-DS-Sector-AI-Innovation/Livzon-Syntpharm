import { defineStatusMap, type StatusMap, type StatusMeta } from '@/lib/design/status'

export function getStatusMeta<T extends string>(
  map: StatusMap<T>,
  value: string | null | undefined,
  fallback: StatusMeta = { label: value || '未知', tone: 'neutral' },
): StatusMeta {
  if (!value) return fallback
  return Object.prototype.hasOwnProperty.call(map, value) ? map[value as T] : fallback
}

/**
 * HR 离职流程状态语义字典（唯一来源）。
 * 遵循 frontend/DESIGN.md §3.4 / §9.2：
 * - 待办 / 当前进行中环节走 brand
 * - 超时 / 缺项 / 警告走 warning
 * - 驳回 / 异常 / 卡点走 error
 * - 办结 / 已签字 / 已完成走 success
 * - 草稿 / 撤回 / 归档 / 跳过走 neutral
 */

export const OFFBOARDING_FLOW_STATUS = defineStatusMap({
  draft: { label: '草稿', tone: 'neutral' },
  approving: { label: '审批中', tone: 'brand' },
  rejected: { label: '已驳回', tone: 'error' },
  withdrawn: { label: '已撤回', tone: 'neutral' },
  handover_pending: { label: '待交接', tone: 'warning' },
  clearance_in_progress: { label: '清退中', tone: 'brand' },
  closing: { label: '待办结', tone: 'warning' },
  closed: { label: '已办结', tone: 'success' },
  archived: { label: '已归档', tone: 'neutral' },
})

export const OFFBOARDING_NODE_STATUS = defineStatusMap({
  waiting: { label: '未到达', tone: 'neutral' },
  active: { label: '审批中', tone: 'brand' },
  approved: { label: '已通过', tone: 'success' },
  rejected: { label: '已驳回', tone: 'error' },
  skipped: { label: '已跳过', tone: 'neutral' },
})

export const OFFBOARDING_CLEARANCE_STATUS = defineStatusMap({
  waiting: { label: '待前置完成', tone: 'neutral' },
  active: { label: '待签字', tone: 'brand' },
  signed: { label: '已签字', tone: 'success' },
})

export const OFFBOARDING_AFTER_ACTION_STATUS = defineStatusMap({
  pending: { label: '待处理', tone: 'warning' },
  in_progress: { label: '办理中', tone: 'info' },
  done: { label: '已完成', tone: 'success' },
})

export const DEPARTURE_SOURCE_STATUS = defineStatusMap({
  manual: { label: '手工录入', tone: 'neutral' },
  offboarding_flow: { label: '流程回流', tone: 'success' },
  reconciliation_backfill: { label: '对账补建', tone: 'info' },
})

export const RECONCILIATION_ANOMALY_STATUS = defineStatusMap({
  missing_in_platform: { label: '平台漏单', tone: 'error' },
  unmapped_node: { label: '节点未映射', tone: 'warning' },
  status_conflict: { label: '状态冲突', tone: 'error' },
})

export const RECONCILIATION_ITEM_STATUS = defineStatusMap({
  pending: { label: '待核对', tone: 'warning' },
  resolved: { label: '已补建', tone: 'success' },
  ignored: { label: '已忽略', tone: 'neutral' },
})

export const OFFBOARDING_ALERT_TYPE = defineStatusMap({
  sla_overdue: { label: '超时提醒', tone: 'warning' },
  stuck_escalate: { label: '卡点升级', tone: 'error' },
  manual_remind: { label: '手动催办', tone: 'info' },
})
