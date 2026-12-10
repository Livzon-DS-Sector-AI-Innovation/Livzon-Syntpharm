/**
 * 业务状态语义字典。
 *
 * 目标：状态的展示文案与颜色只在一个地方定义，页面不再内联 `{ label, color }`。
 * 用法：
 *   const BATCH_STATUS = defineStatusMap({
 *     pending: { label: '待处理', tone: 'warning' },
 *     done: { label: '已完成', tone: 'success' },
 *   })
 *   const meta = resolveStatusMeta(BATCH_STATUS, batch.status)
 *   <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
 */

export type StatusTone = 'success' | 'warning' | 'error' | 'info' | 'brand' | 'neutral'

export interface StatusMeta {
  label: string
  tone: StatusTone
}

export type StatusMap<T extends string> = Record<T, StatusMeta>

/** 声明式定义状态字典，保留字面量 key 的类型收窄。 */
export function defineStatusMap<T extends string>(map: StatusMap<T>): StatusMap<T> {
  return map
}

const UNKNOWN_STATUS: StatusMeta = { label: '未知', tone: 'neutral' }

/** 取状态元信息；空值或字典缺失时回退，不抛异常。 */
export function resolveStatusMeta<T extends string>(
  map: StatusMap<T>,
  value: T | null | undefined,
  fallback: StatusMeta = UNKNOWN_STATUS,
): StatusMeta {
  if (value === null || value === undefined) return fallback
  return Object.prototype.hasOwnProperty.call(map, value) ? map[value] : fallback
}

/** 跨模块通用状态；模块特有状态在模块内用 defineStatusMap 定义。 */
export const COMMON_STATUS = defineStatusMap({
  enabled: { label: '启用', tone: 'success' },
  disabled: { label: '停用', tone: 'neutral' },
  draft: { label: '草稿', tone: 'neutral' },
  pending: { label: '待处理', tone: 'warning' },
  processing: { label: '进行中', tone: 'info' },
  completed: { label: '已完成', tone: 'success' },
  failed: { label: '失败', tone: 'error' },
  cancelled: { label: '已取消', tone: 'neutral' },
})