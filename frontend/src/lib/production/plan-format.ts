/**
 * 生产计划展示格式化（M1）。
 *
 * 口径：年月一律显示为「2026年12月」（列表筛选、矩阵页头、导出提示），
 * 不出现「2026-12」这类原始串；日期仍用 ISO（YYYY-MM-DD）以免排序歧义。
 */

export function formatYearMonth(value?: string | null): string {
  if (!value) return '—'
  const matched = /^(\d{4})-(\d{1,2})/.exec(value)
  if (!matched) return value
  return `${matched[1]}年${Number(matched[2])}月`
}

export function formatPeriod(start?: string | null, end?: string | null): string {
  if (!start || !end) return '—'
  return `${start} ~ ${end}`
}

/** 「2026-12-01」→「2026 年 12 月 1 日」，用于详情页标题 */
export function formatDateZh(value?: string | null): string {
  if (!value) return '—'
  const matched = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(value)
  if (!matched) return value
  return `${Number(matched[1])} 年 ${Number(matched[2])} 月 ${Number(matched[3])} 日`
}

/** 「2026 年 12 月 1 日 - 2026 年 12 月 31 日」，用于详情页标题中的计划区间 */
export function formatPeriodZh(start?: string | null, end?: string | null): string {
  if (!start || !end) return '—'
  return `${formatDateZh(start)} - ${formatDateZh(end)}`
}

export function formatDateTime(value?: string | null): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString('zh-CN', { hour12: false })
}

/** 「2026-12」→「2026年12月」，用于月份筛选下拉 */
export function yearMonthOptions(months: string[]): { value: string; label: string }[] {
  return months.map((month) => ({ value: month, label: formatYearMonth(month) }))
}

const PLAN_CHANGE_FIELD_LABELS: Record<string, string> = {
  'plan.plan_name': '计划名称',
  'plan.period_start': '周期开始',
  'plan.period_end': '周期结束',
  'plan.period_type': '周期口径',
  'plan.notes': '计划备注',
  'line.plan_nature': '计划性质',
  'line.zero_status': '零计划状态',
  'line.row_note': '行备注',
  'line.sort_order': '排序',
}

/** 变更字段路径转可读文案：`cell.2026-12-04.batch_count` → 「2026-12-04 批数」 */
export function formatPlanChangeField(field: string): string {
  const cellMatched = /^cell\.([^.]+)\.(.+)$/.exec(field)
  if (cellMatched) {
    const [, date, column] = cellMatched
    const columnLabel = column === 'batch_count' ? '批数' : column
    return `${date} ${columnLabel}`
  }
  return PLAN_CHANGE_FIELD_LABELS[field] ?? field
}

/** 行展示文案：车间 · 工序 */
export function formatLineLabel(item: { workshop_name: string; step_name: string }): string {
  return `${item.workshop_name} · ${item.step_name}`
}
