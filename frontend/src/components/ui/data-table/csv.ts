import { NON_SORTABLE_KEYS, getByDataIndex, getColumnKey } from './columns'
import type { DataTableColumn } from './types'

/** 以 = + - @ 或制表符开头的单元格会被 Excel/WPS 当公式执行（CSV Injection），前置单引号中和。 */
const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/

function escapeCsvCell(val: unknown): string {
  const raw = val === null || val === undefined ? '' : String(val)
  const str = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`
  }
  return str
}

/** 将当前可见列导出为带 BOM 的 CSV（Excel 打开不乱码） */
export function exportRowsAsCsv<T extends object>(
  rows: T[],
  columns: DataTableColumn<T>[],
  hiddenKeys: Set<string>,
  tableId?: string,
) {
  const exportCols = columns.filter((col, idx) => {
    const key = getColumnKey(col, idx)
    if (hiddenKeys.has(key)) return false
    if (NON_SORTABLE_KEYS.has(key.toLowerCase())) return false
    return col.dataIndex !== undefined
  })
  if (exportCols.length === 0 || rows.length === 0) return

  const header = exportCols
    .map((col, idx) => escapeCsvCell(typeof col.title === 'string' ? col.title : getColumnKey(col, idx)))
    .join(',')
  const body = rows.map((row) =>
    exportCols
      .map((col) => {
        const raw = getByDataIndex(row, col.dataIndex)
        if (raw === null || raw === undefined) return ''
        const text = col.filterLabel ? col.filterLabel(String(raw)) : String(raw)
        return escapeCsvCell(text)
      })
      .join(','),
  )

  const csv = `\uFEFF${[header, ...body].join('\r\n')}`
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `${tableId || '台账数据'}-已选${rows.length}条.csv`
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}