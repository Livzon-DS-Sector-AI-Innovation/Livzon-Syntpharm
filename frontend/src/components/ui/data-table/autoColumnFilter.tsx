'use client'

import type { Key, ReactNode } from 'react'
import { SearchOutlined } from '@ant-design/icons'
import type { TableColumnType } from 'antd'
import type { FilterDropdownProps } from 'antd/es/table/interface'
import { ZH_COLLATOR, getByDataIndex } from './columns'
import { LocalTextFilterDropdown } from './ColumnFilters'
import type { DataTableColumn } from './types'

/** 一个数据列可自动派生的本地筛选能力（低基数枚举，或高基数关键字） */
interface AutoColumnFilter<T> {
  filters?: TableColumnType<T>['filters']
  filterSearch?: TableColumnType<T>['filterSearch']
  filterDropdown?: (props: FilterDropdownProps) => ReactNode
  filterIcon?: (filtered: boolean) => ReactNode
  onFilter?: (value: boolean | Key, record: T) => boolean
}

/**
 * 按列的实际取值分布自动派生列头筛选：
 * - 2~24 个不同取值 → 枚举多选（超过 6 项附搜索框）
 * - 超过 24 个 → 关键字包含匹配
 * - 少于 2 个 → 不提供筛选
 */
export function buildAutoColumnFilter<T extends object>(
  col: DataTableColumn<T>,
  sourceRows: readonly T[],
): AutoColumnFilter<T> | null {
  const titleText = typeof col.title === 'string' ? col.title : '当前列'
  const filterLabel = col.filterLabel

  const uniqueValues = Array.from(
    new Set(
      sourceRows
        .map((row) => getByDataIndex(row, col.dataIndex))
        .filter(
          (v): v is string | number | boolean =>
            v !== null && v !== undefined && v !== '' && typeof v !== 'object',
        )
        .map((v) => String(v)),
    ),
  ).sort((a, b) => ZH_COLLATOR.compare(a, b))

  if (uniqueValues.length >= 2 && uniqueValues.length <= 24) {
    return {
      filters: uniqueValues.map((val) => ({
        text: filterLabel ? filterLabel(val) : val,
        value: val,
      })),
      filterSearch: uniqueValues.length > 6,
      onFilter: (value: boolean | Key, record: T) =>
        String(getByDataIndex(record, col.dataIndex) ?? '') === String(value),
    }
  }

  if (uniqueValues.length > 0) {
    return {
      filterDropdown: (props: FilterDropdownProps) => (
        <LocalTextFilterDropdown
          title={titleText}
          selectedKeys={props.selectedKeys}
          setSelectedKeys={props.setSelectedKeys}
          confirm={props.confirm}
          clearFilters={props.clearFilters}
        />
      ),
      filterIcon: (filtered: boolean) => (
        <SearchOutlined style={{ color: filtered ? 'var(--ant-color-primary)' : undefined }} />
      ),
      onFilter: (value: boolean | Key, record: T) => {
        const raw = getByDataIndex(record, col.dataIndex)
        if (raw === null || raw === undefined) return false
        const text = filterLabel ? filterLabel(String(raw)) : String(raw)
        return text.toLowerCase().includes(String(value).trim().toLowerCase())
      },
    }
  }

  return null
}