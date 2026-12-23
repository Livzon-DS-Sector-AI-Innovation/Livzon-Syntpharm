/**
 * production 模块业务状态字典（唯一来源）。
 *
 * 规范：`frontend/DESIGN.md` §9.2（状态字典只有一处定义 + 唯一渲染器 StatusBadge）、§3.4（tone 判定顺序）。
 * 约定：
 * - 业务文案（label）与原 `types/production.ts` 的 `*_STATUS_OPTIONS` 逐字一致，不改变业务含义；
 * - 颜色只表达语义（tone），不再携带 antd 预设色名；
 * - 状态值仍是后端枚举字符串，字典 key 与枚举值相同。
 *
 * 用法：
 * ```tsx
 * const meta = productionStatusMeta(BATCH_STATUS, record.status)
 * <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
 * ```
 */

import {
  defineStatusMap,
  resolveStatusMeta,
  type StatusMap,
  type StatusMeta,
} from '@/lib/design'

/** 批次状态（原 `BATCH_STATUS_OPTIONS`） */
export const BATCH_STATUS = defineStatusMap({
  draft: { label: '草稿', tone: 'neutral' },
  released: { label: '已下达', tone: 'info' },
  in_progress: { label: '执行中', tone: 'info' },
  completed: { label: '已完成', tone: 'success' },
  cancelled: { label: '已取消', tone: 'neutral' },
})

/** 生产计划状态（原 `PLAN_STATUS_OPTIONS`） */
export const PLAN_STATUS = defineStatusMap({
  draft: { label: '草稿', tone: 'neutral' },
  approved: { label: '已批准', tone: 'success' },
  executing: { label: '执行中', tone: 'info' },
  completed: { label: '已完成', tone: 'success' },
})

/** 工艺规程状态（原 `PROCESS_SPEC_STATUS_OPTIONS`） */
export const PROCESS_SPEC_STATUS = defineStatusMap({
  draft: { label: '草稿', tone: 'neutral' },
  approved: { label: '已批准', tone: 'success' },
  effective: { label: '已生效', tone: 'success' },
  archived: { label: '已归档', tone: 'neutral' },
})

/** 产量记录生产状态（由结束日期派生：无结束日期为生产中，有结束日期为生产完成） */
export const PRODUCT_OUTPUT_STATUS = defineStatusMap({
  in_production: { label: '生产中', tone: 'info' },
  completed: { label: '生产完成', tone: 'success' },
})

/** 计划任务状态（原 `TASK_STATUS_OPTIONS`） */
export const TASK_STATUS = defineStatusMap({
  pending: { label: '待执行', tone: 'warning' },
  assigned: { label: '已分配', tone: 'info' },
  in_progress: { label: '执行中', tone: 'info' },
  completed: { label: '已完成', tone: 'success' },
})

/** 压差审核状态（原 `types/pressure.ts` 的 `AUDIT_STATUS_OPTIONS`） */
export const PRESSURE_AUDIT_STATUS = defineStatusMap({
  pending: { label: '待审核', tone: 'warning' },
  approved: { label: '已通过', tone: 'success' },
  rejected: { label: '已驳回', tone: 'error' },
})

/**
 * 压差录入方式。
 *
 * 旧实现用 antd 预设 `purple` 区分 OCR，属于「装饰性分类色」，DESIGN §4.1 不允许；
 * 这里改为语义区分：OCR 是系统识别（info），手工录入是中性（neutral）。
 */
export const PRESSURE_INPUT_TYPE = defineStatusMap({
  manual: { label: '手动', tone: 'neutral' },
  ocr: { label: 'OCR', tone: 'info' },
})

/** 压差时段值相对标准压差的判定结果（超差阈值 5 Pa，与业务判定一致） */
export const PRESSURE_VALUE_STATE = defineStatusMap({
  normal: { label: '正常', tone: 'neutral' },
  deviation: { label: '超差', tone: 'error' },
})

/**
 * 按业务状态值取元信息（含未知值兜底）。
 *
 * 后端返回的枚举是字符串，与字典 key 一致；为兼容「未来新增状态」不会崩，
 * 统一收口到 `resolveStatusMeta` 的 fallback（未知 / neutral）。
 */
export function productionStatusMeta<T extends string>(
  map: StatusMap<T>,
  value: string | null | undefined,
): StatusMeta {
  return resolveStatusMeta(map, (value ?? undefined) as T | undefined)
}

/** 状态字典 → 筛选下拉选项（保持字典定义顺序）。 */
export function statusFilterOptions<T extends string>(map: StatusMap<T>): { value: T; label: string }[] {
  return (Object.keys(map) as T[]).map((value) => ({ value, label: map[value].label }))
}