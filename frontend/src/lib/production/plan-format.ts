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
