import type { Key } from 'react'
import type { TableProps } from 'antd'
import type { DataTableColumn } from './types'

export const NON_SORTABLE_KEYS = new Set(['action', 'actions', 'operation', 'operations', 'ops'])
export const ZH_COLLATOR = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' })
const ISO_DATE_RE = /^\d{4}[-/]\d{1,2}[-/]\d{1,2}(?:[T\s]\d{1,2}:\d{2}(?::\d{2})?)?/

export function getByDataIndex<T extends object>(
  record: T,
  dataIndex: DataTableColumn<T>['dataIndex'],
): unknown {
  if (dataIndex === undefined || dataIndex === null) return undefined
  if (Array.isArray(dataIndex)) {
    let cursor: unknown = record
    for (const seg of dataIndex) {
      if (cursor === null || cursor === undefined || typeof cursor !== 'object') return undefined
      cursor = (cursor as Record<string | number, unknown>)[seg as string | number]
    }
    return cursor
  }
  return (record as Record<string | number, unknown>)[dataIndex as string | number]
}

export function getColumnKey<T extends object>(col: DataTableColumn<T>, index: number): string {
  if (col.key !== undefined && col.key !== null) return String(col.key)
  if (Array.isArray(col.dataIndex)) return col.dataIndex.join('.')
  if (col.dataIndex !== undefined && col.dataIndex !== null) return String(col.dataIndex)
  return `col-${index}`
}

export function resolveRecordKey<T extends object>(
  record: T,
  rowKey: TableProps<T>['rowKey'],
  index: number,
): Key {
  if (typeof rowKey === 'function') return rowKey(record, index)
  if (typeof rowKey === 'string') {
    const val = (record as Record<string, unknown>)[rowKey]
    if (val !== undefined && val !== null) return String(val)
  }
  const fallback =
    (record as Record<string, unknown>).id ?? (record as Record<string, unknown>).key
  if (fallback !== undefined && fallback !== null) return String(fallback)
  return `row-${index}`
}

/** 智能比较：空值置底、数值/日期按语义排序、其余按中文拼音 */
export function smartCompare(a: unknown, b: unknown): number {
  const aEmpty = a === null || a === undefined || a === ''
  const bEmpty = b === null || b === undefined || b === ''
  if (aEmpty && bEmpty) return 0
  if (aEmpty) return 1
  if (bEmpty) return -1

  if (typeof a === 'number' && typeof b === 'number') {
    return a - b
  }

  if (typeof a === 'boolean' && typeof b === 'boolean') {
    return Number(a) - Number(b)
  }

  const sa = String(a).trim()
  const sb = String(b).trim()

  // 纯数值字符串比较
  const na = Number(sa)
  const nb = Number(sb)
  if (!Number.isNaN(na) && !Number.isNaN(nb) && sa !== '' && sb !== '') {
    return na - nb
  }

  // 日期字符串比较
  if (ISO_DATE_RE.test(sa) && ISO_DATE_RE.test(sb)) {
    const ta = Date.parse(sa.replace(/-/g, '/'))
    const tb = Date.parse(sb.replace(/-/g, '/'))
    if (!Number.isNaN(ta) && !Number.isNaN(tb)) {
      return ta - tb
    }
  }

  return ZH_COLLATOR.compare(sa, sb)
}