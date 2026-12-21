'use client'

import { useState, type ReactNode } from 'react'
import { Button, DatePicker, Input, Select, Tag } from 'antd'
import {
  FilterOutlined,
  ReloadOutlined,
  SearchOutlined,
} from '@ant-design/icons'
import type { Dayjs } from 'dayjs'

export interface FilterOption {
  label: string
  value: string | number
}

export interface FilterFieldConfig {
  key: string
  label: string
  type: 'select' | 'multiSelect' | 'dateRange' | 'custom'
  placeholder?: string
  options?: FilterOption[]
  width?: number
  /** 放入折叠高级筛选区 */
  advanced?: boolean
  /** type === 'custom' 时的渲染函数 */
  render?: (value: unknown, onChange: (val: unknown) => void) => ReactNode
}

export interface FilterBarSearchConfig {
  value: string
  onChange: (value: string) => void
  onSearch?: (value: string) => void
  placeholder?: string
  width?: number
}

export interface FilterBarProps {
  search?: FilterBarSearchConfig
  filters?: FilterFieldConfig[]
  filterValues?: Record<string, unknown>
  onFilterChange?: (key: string, value: unknown) => void
  onReset?: () => void
  /** 额外自定义筛选控件插槽（兼容已有 PersonSelect / DepartmentTreeSelect 等） */
  extraFilters?: ReactNode
  /** 右侧主操作插槽（新建 / 导出 / 刷新等） */
  actions?: ReactNode
  className?: string
}

function isFilled(value: unknown): boolean {
  if (value === undefined || value === null || value === '') return false
  if (Array.isArray(value)) return value.length > 0 && value.some((item) => item !== null && item !== undefined && item !== '')
  return true
}

function formatFilterChip(field: FilterFieldConfig, value: unknown): string {
  if (field.type === 'select') {
    const match = field.options?.find((opt) => String(opt.value) === String(value))
    return `${field.label}: ${match ? match.label : String(value)}`
  }
  if (field.type === 'multiSelect' && Array.isArray(value)) {
    const labels = value.map((v) => {
      const match = field.options?.find((opt) => String(opt.value) === String(v))
      return match ? match.label : String(v)
    })
    return `${field.label}: ${labels.join('、')}`
  }
  if (field.type === 'dateRange' && Array.isArray(value) && value.length === 2) {
    const [start, end] = value as [Dayjs | string | null, Dayjs | string | null]
    const s = start && typeof start !== 'string' && 'format' in start ? start.format('YYYY-MM-DD') : String(start ?? '')
    const e = end && typeof end !== 'string' && 'format' in end ? end.format('YYYY-MM-DD') : String(end ?? '')
    return `${field.label}: ${s} ~ ${e}`
  }
  return `${field.label}: ${String(value)}`
}

/**
 * 全站统一筛选工具栏：
 * - 单行清爽排布：左侧搜索 + 核心筛选 + 高级筛选折叠，右侧操作位
 * - 生效筛选自动生成紧凑 Chip 与一键重置
 */
export function FilterBar({
  search,
  filters = [],
  filterValues = {},
  onFilterChange,
  onReset,
  extraFilters,
  actions,
  className = '',
}: FilterBarProps) {
  const [showAdvanced, setShowAdvanced] = useState(false)

  const primaryFilters = filters.filter((f) => !f.advanced)
  const advancedFilters = filters.filter((f) => f.advanced)

  const activeChips = filters.filter((f) => isFilled(filterValues[f.key]))
  const activeAdvancedCount = advancedFilters.filter((f) => isFilled(filterValues[f.key])).length
  // extraFilters 是受控插槽（PersonSelect / DepartmentTreeSelect 等），此处看不到其取值，
  // 因此只要存在自定义筛选就露出「重置」，避免筛选生效后没有一键清空入口。
  const hasAnyActive =
    activeChips.length > 0 || Boolean(search?.value?.trim()) || Boolean(extraFilters)

  const renderField = (field: FilterFieldConfig) => {
    const value = filterValues[field.key]
    const handleChange = (val: unknown) => onFilterChange?.(field.key, val)

    if (field.type === 'custom' && field.render) {
      return <div key={field.key}>{field.render(value, handleChange)}</div>
    }

    if (field.type === 'dateRange') {
      return (
        <DatePicker.RangePicker
          key={field.key}
          value={(value as [Dayjs | null, Dayjs | null] | null) ?? null}
          onChange={(dates) => handleChange(dates)}
          placeholder={[`${field.label}起`, `${field.label}止`]}
          allowClear
          style={{ width: field.width ?? 232, flexShrink: 0 }}
        />
      )
    }

    return (
      <Select
        key={field.key}
        mode={field.type === 'multiSelect' ? 'multiple' : undefined}
        maxTagCount="responsive"
        allowClear
        showSearch
        optionFilterProp="label"
        placeholder={field.placeholder ?? field.label}
        options={field.options}
        value={(value as string | number | Array<string | number> | undefined) ?? undefined}
        onChange={(val) => handleChange(val)}
        style={{ width: field.width ?? 148, flexShrink: 0 }}
      />
    )
  }

  return (
    <div className={`space-y-2 ${className}`}>
      {/* 单行紧凑排布：搜索与筛选按固定窄宽度同行；空间不足时才换行（仅 <640px 占满整行） */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          {search && (
            <Input
              allowClear
              value={search.value}
              onChange={(e) => search.onChange(e.target.value)}
              onPressEnter={() => search.onSearch?.(search.value)}
              placeholder={search.placeholder ?? '搜索关键词'}
              prefix={<SearchOutlined className="text-[var(--ant-color-text-tertiary)]" />}
              style={{ width: search.width ?? 180, flexShrink: 0 }}
            />
          )}

          {primaryFilters.map(renderField)}

          {extraFilters}

          {advancedFilters.length > 0 && (
            <Button
              type={showAdvanced || activeAdvancedCount > 0 ? 'default' : 'text'}
              icon={<FilterOutlined />}
              onClick={() => setShowAdvanced((prev) => !prev)}
            >
              筛选{activeAdvancedCount > 0 ? ` (${activeAdvancedCount})` : ''}
            </Button>
          )}

          {hasAnyActive && onReset && (
            <Button type="link" size="small" icon={<ReloadOutlined />} onClick={onReset}>
              重置
            </Button>
          )}
        </div>

        {actions && (
          <div className="ml-auto flex shrink-0 flex-wrap items-center gap-2">{actions}</div>
        )}
      </div>

      {/* 折叠的高级筛选区 */}
      {advancedFilters.length > 0 && showAdvanced && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-2.5">
          {advancedFilters.map(renderField)}
        </div>
      )}

      {/* 已生效筛选标签 */}
      {activeChips.length > 0 && onFilterChange && (
        <div className="flex flex-wrap items-center gap-1.5">
          {activeChips.map((field) => (
            <Tag
              key={field.key}
              closable
              color="processing"
              onClose={() => onFilterChange(field.key, undefined)}
              style={{
                marginInlineEnd: 0,
                maxWidth: 280,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {formatFilterChip(field, filterValues[field.key])}
            </Tag>
          ))}
        </div>
      )}
    </div>
  )
}
