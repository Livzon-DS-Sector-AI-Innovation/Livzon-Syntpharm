'use client'

import { useMemo, useState, type Key, type ReactNode } from 'react'
import { Button, Checkbox, Divider, Dropdown, Input, Popover, Table, Tooltip } from 'antd'
import type { TableColumnType, TableProps } from 'antd'
import {
  CheckOutlined,
  CloseOutlined,
  ColumnHeightOutlined,
  DownloadOutlined,
  FilterFilled,
  ReloadOutlined,
  SearchOutlined,
  SettingOutlined,
} from '@ant-design/icons'
import { DataUnavailable } from '@/components/common/DataUnavailable'
import {
  FilterBar,
  type FilterBarSearchConfig,
  type FilterFieldConfig,
} from './FilterBar'

export type DataTableDensity = 'middle' | 'small'

export interface DataTableSelectionHelpers {
  clearSelection: () => void
}

export interface DataTableColumnFilterOption {
  label: string
  value: string | number
}

export interface DataTableColumnFilter {
  type: 'select' | 'text'
  /** select 模式下的选项列表 */
  options?: readonly DataTableColumnFilterOption[]
  /** 当前已生效值（直接绑定后端查询参数） */
  value?: string | number
  /** 用户选择/输入/重置时回调（触发跨分页全库查询） */
  onChange: (value: string | number | undefined) => void
  placeholder?: string
}

export interface DataTableColumn<T> extends TableColumnType<T> {
  /** 是否开启自动排序（默认 true；操作列与无 dataIndex 列默认不开启） */
  sortable?: boolean
  /** 后端联动的跨分页列头真筛选（优先级高于本地自动筛选） */
  columnFilter?: DataTableColumnFilter
  /** 是否开启本地列头快速筛选（默认跟随 columnFilterMode="auto" 开启；后端分页表应设 columnFilterMode="manual" 避免误导） */
  filterable?: boolean
  /** 将原始字段值映射为列筛选/导出展示文案（适合英文枚举状态列） */
  filterLabel?: (value: string) => string
  /** 使用等宽字体与数字对齐（适合编号、日期、金额、数量列） */
  mono?: boolean
  /** 默认隐藏该列（用户可在列设置中勾选开启） */
  defaultHidden?: boolean
}

export interface DataTableProps<T extends object>
  extends Omit<TableProps<T>, 'columns' | 'size' | 'title'> {
  /** 表格唯一标识（用于列显隐/密度偏好与导出文件名） */
  tableId?: string
  columns: DataTableColumn<T>[]
  /** 排序模式：auto = 自动为未配置 sorter 的列注入智能本地排序；server = 透传后端排序 */
  sortMode?: 'auto' | 'server'
  /** 列头筛选模式：auto = 自动为数据列提供列头枚举/文本筛选；manual = 仅对显式 filterable:true 的列启用 */
  columnFilterMode?: 'auto' | 'manual'
  /** 开启勾选行与上下文操作栏（传入单选/批量操作渲染函数时自动开启） */
  selectable?: boolean
  /** 仅勾选 1 行时出现在上下文操作栏的单个操作 */
  renderSingleActions?: (record: T, helpers: DataTableSelectionHelpers) => ReactNode
  /** 勾选多行时出现在上下文操作栏的批量操作（若未传 renderSingleActions，单选时也会渲染） */
  renderBatchActions?: (records: T[], helpers: DataTableSelectionHelpers) => ReactNode
  /** 勾选任意行数（>=1）时始终渲染的通用操作 */
  renderSelectionActions?: (records: T[], helpers: DataTableSelectionHelpers) => ReactNode
  /** 开启勾选行操作栏时，是否附带内置「导出已选 CSV」按钮，默认 true */
  enableExportSelected?: boolean
  /** 顶部搜索配置 */
  search?: FilterBarSearchConfig
  /** 启用零样板内置前端搜索（仅在未传受控 search 时生效，适合中小规模前端全量数据表） */
  localSearchPlaceholder?: string
  /** 声明式筛选器 */
  filters?: FilterFieldConfig[]
  filterValues?: Record<string, unknown>
  onFilterChange?: (key: string, value: unknown) => void
  onResetFilters?: () => void
  /** 额外自定义筛选控件 */
  extraFilters?: ReactNode
  /** 表格上方工具栏右侧主操作（如新建、导出按钮） */
  toolbarExtra?: ReactNode
  /** 表格左上角极简标题或统计信息（可选） */
  headerMeta?: ReactNode
  /** 刷新回调（传入后右侧工具条显示刷新按钮） */
  onRefresh?: () => void
  /** 数据加载失败异常：自动降级为紧凑 DataUnavailable，不伪装成空表 */
  error?: unknown
  /** 失败重试回调（未传时复用 onRefresh） */
  onRetry?: () => void
  /** 是否显示右上角列配置与密度工具，默认 true */
  showTools?: boolean
  /** 默认密度 */
  defaultDensity?: DataTableDensity
  /** 是否包裹统一圆角表面容器，默认 true */
  borderedContainer?: boolean
  className?: string
}

const NON_SORTABLE_KEYS = new Set(['action', 'actions', 'operation', 'operations', 'ops'])
const ZH_COLLATOR = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' })
const ISO_DATE_RE = /^\d{4}[-/]\d{1,2}[-/]\d{1,2}(?:[T\s]\d{1,2}:\d{2}(?::\d{2})?)?/

function getByDataIndex<T extends object>(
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

function getColumnKey<T extends object>(col: DataTableColumn<T>, index: number): string {
  if (col.key !== undefined && col.key !== null) return String(col.key)
  if (Array.isArray(col.dataIndex)) return col.dataIndex.join('.')
  if (col.dataIndex !== undefined && col.dataIndex !== null) return String(col.dataIndex)
  return `col-${index}`
}

function resolveRecordKey<T extends object>(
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

function escapeCsvCell(val: unknown): string {
  const str = val === null || val === undefined ? '' : String(val)
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`
  }
  return str
}

function exportRowsAsCsv<T extends object>(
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

function smartCompare(a: unknown, b: unknown): number {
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

function ServerSelectFilterDropdown({
  title,
  options,
  value,
  onChange,
  close,
}: {
  title: string
  options: readonly DataTableColumnFilterOption[]
  value?: string | number
  onChange: (val: string | number | undefined) => void
  close: () => void
}) {
  const [kw, setKw] = useState('')
  const filtered = kw.trim()
    ? options.filter((o) => o.label.toLowerCase().includes(kw.trim().toLowerCase()))
    : options

  return (
    <div className="w-[216px] p-2" onKeyDown={(e) => e.stopPropagation()}>
      {options.length > 6 && (
        <div className="mb-1.5">
          <Input
            size="small"
            allowClear
            prefix={<SearchOutlined className="text-[var(--text-tertiary)]" />}
            placeholder={`搜索${title}`}
            value={kw}
            onChange={(e) => setKw(e.target.value)}
          />
        </div>
      )}
      <div className="max-h-[220px] space-y-0.5 overflow-y-auto py-0.5">
        {filtered.length === 0 ? (
          <div className="py-3 text-center text-[12px] text-[var(--text-tertiary)]">无匹配选项</div>
        ) : (
          filtered.map((opt) => {
            const active = value !== undefined && String(value) === String(opt.value)
            return (
              <button
                key={String(opt.value)}
                type="button"
                onClick={() => {
                  onChange(active ? undefined : opt.value)
                  close()
                }}
                className={`flex w-full cursor-pointer items-center justify-between rounded-[6px] px-2.5 py-1.5 text-left text-[12.5px] transition-colors ${
                  active
                    ? 'bg-[var(--brand-tint)] font-medium text-[var(--brand-primary)]'
                    : 'text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
                }`}
              >
                <span className="truncate">{opt.label}</span>
                {active && <CheckOutlined className="ml-2 shrink-0 text-[11px]" />}
              </button>
            )
          })
        )}
      </div>
      <div className="mt-1.5 flex items-center justify-between border-t border-[var(--border-subtle)] pt-1.5">
        <span className="text-[11px] text-[var(--text-tertiary)]">全库筛选</span>
        <Button
          type="link"
          size="small"
          disabled={value === undefined || value === ''}
          onClick={() => {
            onChange(undefined)
            setKw('')
            close()
          }}
        >
          重置
        </Button>
      </div>
    </div>
  )
}

function ServerTextFilterDropdown({
  title,
  placeholder,
  value,
  onChange,
  close,
}: {
  title: string
  placeholder?: string
  value?: string | number
  onChange: (val: string | number | undefined) => void
  close: () => void
}) {
  const [draft, setDraft] = useState(() => (value !== undefined ? String(value) : ''))
  const [syncedValue, setSyncedValue] = useState(value)
  if (syncedValue !== value) {
    setSyncedValue(value)
    setDraft(value !== undefined ? String(value) : '')
  }

  const apply = () => {
    const trimmed = draft.trim()
    onChange(trimmed || undefined)
    close()
  }

  return (
    <div className="w-[228px] space-y-2 p-2.5" onKeyDown={(e) => e.stopPropagation()}>
      <Input
        size="small"
        allowClear
        placeholder={placeholder || `输入${title}（全库筛选）`}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onPressEnter={apply}
      />
      <div className="flex items-center justify-between">
        <span className="text-[11px] text-[var(--text-tertiary)]">全库筛选</span>
        <div className="flex items-center gap-1.5">
          <Button
            size="small"
            onClick={() => {
              setDraft('')
              onChange(undefined)
              close()
            }}
          >
            重置
          </Button>
          <Button type="primary" size="small" icon={<SearchOutlined />} onClick={apply}>
            筛选
          </Button>
        </div>
      </div>
    </div>
  )
}

/**
 * 智合 · IntelliOne 全站统一数据列表组件
 *
 * 内置能力：
 * 1. 全站一致的极简表头、行高、等宽编码排版与亮/暗模式适配
 * 2. 开箱即用的列排序（auto 模式自动智能比较；server 模式透传后端）
 * 3. 顶部筛选栏 + 全列按列筛选（低基数自动枚举筛选、高基数自动关键字检索）
 * 4. 勾选行上下文操作栏（勾选 1 行出现单个操作，勾选多行切换批量操作 + 内置导出已选）
 * 5. 密度切换（标准/紧凑）+ 列显隐设置 + 刷新按钮 + 异常自动降级 DataUnavailable
 */
export function DataTable<T extends object>({
  tableId,
  columns,
  dataSource,
  sortMode = 'auto',
  columnFilterMode = 'auto',
  selectable,
  renderSingleActions,
  renderBatchActions,
  renderSelectionActions,
  enableExportSelected = true,
  search,
  localSearchPlaceholder,
  filters,
  filterValues,
  onFilterChange,
  onResetFilters,
  extraFilters,
  toolbarExtra,
  headerMeta,
  onRefresh,
  error,
  onRetry,
  showTools = true,
  defaultDensity = 'middle',
  borderedContainer = true,
  pagination,
  loading,
  scroll,
  rowKey,
  rowSelection,
  className = '',
  ...tableProps
}: DataTableProps<T>) {
  const [density, setDensity] = useState<DataTableDensity>(defaultDensity)
  const [localKeyword, setLocalKeyword] = useState('')
  const [internalSelectedKeys, setInternalSelectedKeys] = useState<Key[]>([])
  const [hiddenKeys, setHiddenKeys] = useState<Set<string>>(() => {
    const initial = new Set<string>()
    columns.forEach((col, idx) => {
      if (col.defaultHidden) initial.add(getColumnKey(col, idx))
    })
    return initial
  })

  const effectiveSearch: FilterBarSearchConfig | undefined = search
    ? search
    : localSearchPlaceholder
      ? {
          value: localKeyword,
          onChange: setLocalKeyword,
          placeholder: localSearchPlaceholder,
        }
      : undefined

  // 内置零样板前端关键词过滤（仅当使用 localSearchPlaceholder 时生效）
  const filteredData = useMemo(() => {
    const rows = dataSource ?? []
    if (search || !localSearchPlaceholder || !localKeyword.trim()) {
      return rows
    }
    const q = localKeyword.trim().toLowerCase()
    return rows.filter((row) =>
      columns.some((col) => {
        if (col.dataIndex === undefined) return false
        const val = getByDataIndex(row, col.dataIndex)
        if (val === null || val === undefined) return false
        return String(val).toLowerCase().includes(q)
      }),
    )
  }, [dataSource, search, localSearchPlaceholder, localKeyword, columns])

  // 勾选状态管理（支持外部受控 rowSelection 或组件内置管理）
  const hasSelectionBar = Boolean(
    selectable || renderSingleActions || renderBatchActions || renderSelectionActions,
  )
  const isControlledSelection = rowSelection?.selectedRowKeys !== undefined
  const activeSelectedKeys = useMemo<Key[]>(() => {
    const rawKeys = isControlledSelection
      ? (rowSelection?.selectedRowKeys ?? [])
      : internalSelectedKeys
    if (rawKeys.length === 0) return []
    const validKeySet = new Set(
      filteredData.map((row, idx) => String(resolveRecordKey(row, rowKey, idx))),
    )
    return rawKeys.filter((k) => validKeySet.has(String(k)))
  }, [isControlledSelection, rowSelection?.selectedRowKeys, internalSelectedKeys, filteredData, rowKey])

  const selectedRows = useMemo<T[]>(() => {
    if (activeSelectedKeys.length === 0) return []
    const keySet = new Set(activeSelectedKeys.map(String))
    return filteredData.filter((row, idx) =>
      keySet.has(String(resolveRecordKey(row, rowKey, idx))),
    )
  }, [activeSelectedKeys, filteredData, rowKey])

  const clearSelection = () => {
    if (!isControlledSelection) {
      setInternalSelectedKeys([])
    }
    rowSelection?.onChange?.([], [], { type: 'none' })
  }

  const mergedRowSelection: TableProps<T>['rowSelection'] = hasSelectionBar
    ? {
        preserveSelectedRowKeys: false,
        ...rowSelection,
        selectedRowKeys: activeSelectedKeys,
        onChange: (keys, rows, info) => {
          if (!isControlledSelection) {
            setInternalSelectedKeys(keys)
          }
          rowSelection?.onChange?.(keys, rows, info)
        },
      }
    : rowSelection

  // 自动增强列：排序、按列筛选（低基数枚举 + 高基数搜索）、等宽数字排版与列显隐
  const enhancedColumns = useMemo<TableColumnType<T>[]>(() => {
    const sourceRows = dataSource ?? []
    const result: TableColumnType<T>[] = []

    columns.forEach((col, index) => {
      const colKey = getColumnKey(col, index)
      if (hiddenKeys.has(colKey)) return

      const {
        sortable,
        columnFilter,
        filterable,
        filterLabel,
        mono,
        defaultHidden: _defaultHidden,
        className: colClassName,
        ...rest
      } = col
      void _defaultHidden

      const isActionCol =
        NON_SORTABLE_KEYS.has(colKey.toLowerCase()) ||
        col.fixed === 'right' ||
        (col.dataIndex === undefined && col.sorter === undefined)

      // 排序增强
      let resolvedSorter = rest.sorter
      if (resolvedSorter === undefined && sortMode === 'auto' && sortable !== false && !isActionCol) {
        resolvedSorter = (a: T, b: T) =>
          smartCompare(getByDataIndex(a, col.dataIndex), getByDataIndex(b, col.dataIndex))
      }

      // 按列筛选增强：优先使用后端联动 columnFilter，其次才在 auto 模式下注入本地列筛选
      let resolvedFilters = rest.filters
      let resolvedOnFilter = rest.onFilter
      let resolvedFilterSearch = rest.filterSearch
      let resolvedFilterDropdown = rest.filterDropdown
      let resolvedFilterIcon = rest.filterIcon
      let resolvedFiltered = rest.filtered

      if (columnFilter) {
        const isActive = columnFilter.value !== undefined && columnFilter.value !== ''
        const colTitleText = typeof col.title === 'string' ? col.title : '当前列'
        resolvedFiltered = isActive
        resolvedFilterIcon = () =>
          columnFilter.type === 'text' ? (
            <SearchOutlined style={{ color: isActive ? 'var(--brand-primary)' : undefined }} />
          ) : (
            <FilterFilled style={{ color: isActive ? 'var(--brand-primary)' : undefined }} />
          )
        resolvedFilterDropdown = ({ close }) =>
          columnFilter.type === 'select' ? (
            <ServerSelectFilterDropdown
              title={colTitleText}
              options={columnFilter.options ?? []}
              value={columnFilter.value}
              onChange={columnFilter.onChange}
              close={close}
            />
          ) : (
            <ServerTextFilterDropdown
              title={colTitleText}
              placeholder={columnFilter.placeholder}
              value={columnFilter.value}
              onChange={columnFilter.onChange}
              close={close}
            />
          )
      }

      const shouldAutoFilter =
        !columnFilter &&
        !isActionCol &&
        col.dataIndex !== undefined &&
        !resolvedFilters &&
        !resolvedFilterDropdown &&
        (columnFilterMode === 'auto' ? filterable !== false : filterable === true)

      if (shouldAutoFilter && sourceRows.length > 0) {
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
          resolvedFilters = uniqueValues.map((val) => ({
            text: filterLabel ? filterLabel(val) : val,
            value: val,
          }))
          resolvedFilterSearch = uniqueValues.length > 6
          resolvedOnFilter = (value: boolean | Key, record: T) =>
            String(getByDataIndex(record, col.dataIndex) ?? '') === String(value)
        } else if (uniqueValues.length > 0) {
          const colTitleText = typeof col.title === 'string' ? col.title : '当前列'
          resolvedFilterDropdown = ({
            setSelectedKeys,
            selectedKeys,
            confirm,
            clearFilters,
          }) => (
            <div className="w-[220px] space-y-2 p-2.5" onKeyDown={(e) => e.stopPropagation()}>
              <Input
                size="small"
                allowClear
                placeholder={`筛选${colTitleText}`}
                value={selectedKeys[0] ? String(selectedKeys[0]) : ''}
                onChange={(e) =>
                  setSelectedKeys(e.target.value ? [e.target.value] : [])
                }
                onPressEnter={() => confirm()}
              />
              <div className="flex items-center justify-end gap-1.5">
                <Button
                  size="small"
                  onClick={() => {
                    clearFilters?.()
                    confirm()
                  }}
                >
                  重置
                </Button>
                <Button
                  type="primary"
                  size="small"
                  icon={<SearchOutlined />}
                  onClick={() => confirm()}
                >
                  筛选
                </Button>
              </div>
            </div>
          )
          resolvedFilterIcon = (filtered: boolean) => (
            <SearchOutlined
              style={{
                color: filtered ? 'var(--brand-primary)' : undefined,
              }}
            />
          )
          resolvedOnFilter = (value: boolean | Key, record: T) => {
            const raw = getByDataIndex(record, col.dataIndex)
            if (raw === null || raw === undefined) return false
            const text = filterLabel ? filterLabel(String(raw)) : String(raw)
            return text.toLowerCase().includes(String(value).trim().toLowerCase())
          }
        }
      }

      const mergedClassName = [
        colClassName,
        mono ? 'mono-code tabular-nums-strict' : '',
      ]
        .filter(Boolean)
        .join(' ')

      result.push({
        ...rest,
        key: colKey,
        sorter: resolvedSorter,
        filters: resolvedFilters,
        filtered: resolvedFiltered,
        filterSearch: resolvedFilterSearch,
        filterDropdown: resolvedFilterDropdown,
        filterIcon: resolvedFilterIcon,
        onFilter: resolvedOnFilter,
        className: mergedClassName || undefined,
      })
    })

    return result
  }, [columns, dataSource, hiddenKeys, sortMode, columnFilterMode])

  const configurableCols = useMemo(
    () =>
      columns
        .map((col, idx) => ({
          key: getColumnKey(col, idx),
          title: typeof col.title === 'string' ? col.title : getColumnKey(col, idx),
        }))
        .filter((item) => !NON_SORTABLE_KEYS.has(item.key.toLowerCase())),
    [columns],
  )

  const toggleColumn = (key: string, visible: boolean) => {
    setHiddenKeys((prev) => {
      const next = new Set(prev)
      if (visible) {
        next.delete(key)
      } else {
        next.add(key)
      }
      return next
    })
  }

  const resetColumns = () => {
    const initial = new Set<string>()
    columns.forEach((col, idx) => {
      if (col.defaultHidden) initial.add(getColumnKey(col, idx))
    })
    setHiddenKeys(initial)
  }

  const hasToolbar = Boolean(
    effectiveSearch ||
      (filters && filters.length > 0) ||
      extraFilters ||
      toolbarExtra ||
      headerMeta ||
      onRefresh ||
      showTools,
  )

  const toolsNode = (
    <div className="flex items-center gap-1.5">
      {toolbarExtra}
      {onRefresh && (
        <Tooltip title="刷新">
          <Button
            icon={<ReloadOutlined />}
            onClick={onRefresh}
            aria-label="刷新列表"
          />
        </Tooltip>
      )}
      {showTools && (
        <>
          <Dropdown
            trigger={['click']}
            menu={{
              selectedKeys: [density],
              items: [
                { key: 'middle', label: '标准密度' },
                { key: 'small', label: '紧凑密度' },
              ],
              onClick: ({ key }) => setDensity(key as DataTableDensity),
            }}
          >
            <Tooltip title="行高密度">
              <Button icon={<ColumnHeightOutlined />} aria-label="行高密度" />
            </Tooltip>
          </Dropdown>

          {configurableCols.length > 1 && (
            <Popover
              trigger="click"
              placement="bottomRight"
              content={
                <div className="w-[188px] space-y-2">
                  <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-1.5">
                    <span className="text-[12.5px] font-semibold text-[var(--text-primary)]">
                      列显示
                    </span>
                    <button
                      type="button"
                      onClick={resetColumns}
                      className="text-[12px] text-[var(--brand-primary)] hover:underline cursor-pointer"
                    >
                      重置
                    </button>
                  </div>
                  <div className="flex max-h-[240px] flex-col gap-1.5 overflow-y-auto py-0.5">
                    {configurableCols.map((col) => (
                      <Checkbox
                        key={col.key}
                        checked={!hiddenKeys.has(col.key)}
                        onChange={(e) => toggleColumn(col.key, e.target.checked)}
                      >
                        <span className="text-[12.5px]">{col.title}</span>
                      </Checkbox>
                    ))}
                  </div>
                </div>
              }
            >
              <Tooltip title="列设置">
                <Button icon={<SettingOutlined />} aria-label="列设置" />
              </Tooltip>
            </Popover>
          )}
        </>
      )}
    </div>
  )

  const mergedPagination: TableProps<T>['pagination'] =
    pagination === false
      ? false
      : {
          showSizeChanger: true,
          showTotal: (total) => `共 ${total} 条`,
          ...(typeof pagination === 'object' ? pagination : {}),
        }

  const retryHandler = onRetry ?? onRefresh
  const selectionHelpers: DataTableSelectionHelpers = { clearSelection }
  const isSingleSelected = selectedRows.length === 1
  const contextualActions =
    selectedRows.length === 0
      ? null
      : isSingleSelected && renderSingleActions
        ? renderSingleActions(selectedRows[0], selectionHelpers)
        : renderBatchActions
          ? renderBatchActions(selectedRows, selectionHelpers)
          : null

  const activeColumnFilters = useMemo(() => {
    const list: { key: string; title: string; valueLabel: string; clear: () => void }[] = []
    columns.forEach((col, idx) => {
      const cf = col.columnFilter
      if (!cf || cf.value === undefined || cf.value === '') return
      const colKey = getColumnKey(col, idx)
      const title = typeof col.title === 'string' ? col.title : colKey
      const matchedOpt = cf.options?.find((o) => String(o.value) === String(cf.value))
      list.push({
        key: colKey,
        title,
        valueLabel: matchedOpt?.label ?? String(cf.value),
        clear: () => cf.onChange(undefined),
      })
    })
    return list
  }, [columns])

  return (
    <div
      data-table-id={tableId}
      className={`${borderedContainer ? 'io-datatable-surface' : ''} ${className}`}
    >
      {hasToolbar && (
        <div className="border-b border-[var(--border-subtle)] px-4 py-3">
          {headerMeta && <div className="mb-2.5">{headerMeta}</div>}
          <FilterBar
            search={effectiveSearch}
            filters={filters}
            filterValues={filterValues}
            onFilterChange={onFilterChange}
            onReset={
              onResetFilters ??
              (localSearchPlaceholder ? () => setLocalKeyword('') : undefined)
            }
            extraFilters={extraFilters}
            actions={toolsNode}
          />
          {activeColumnFilters.length > 0 && (
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              <span className="text-[12px] text-[var(--text-tertiary)]">已按列筛选：</span>
              {activeColumnFilters.map((chip) => (
                <span
                  key={chip.key}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--brand-border)] bg-[var(--brand-tint)] px-2.5 py-0.5 text-[12px] text-[var(--brand-primary)]"
                >
                  <span className="text-[var(--text-secondary)]">{chip.title}:</span>
                  <span className="font-medium">{chip.valueLabel}</span>
                  <button
                    type="button"
                    aria-label={`清除${chip.title}筛选`}
                    onClick={chip.clear}
                    className="ml-0.5 inline-flex cursor-pointer items-center text-[var(--brand-primary)] hover:opacity-75"
                  >
                    <CloseOutlined className="text-[10px]" />
                  </button>
                </span>
              ))}
              <button
                type="button"
                onClick={() => {
                  if (onResetFilters) {
                    onResetFilters()
                  } else {
                    activeColumnFilters.forEach((c) => c.clear())
                  }
                }}
                className="ml-1 cursor-pointer text-[12px] text-[var(--text-secondary)] hover:text-[var(--brand-primary)]"
              >
                清除全部
              </button>
            </div>
          )}
        </div>
      )}

      {hasSelectionBar && selectedRows.length > 0 && (
        <div
          role="region"
          aria-label="已选行操作栏"
          className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--brand-border)] bg-[var(--brand-tint)] px-4 py-2.5"
        >
          <div className="flex items-center gap-2.5 text-[13px]">
            <span className="inline-flex items-center rounded-full bg-[var(--brand-primary)] px-2.5 py-0.5 text-[12px] font-semibold text-white tabular-nums-strict">
              已选 {selectedRows.length} 项
            </span>
            <span className="text-[12px] font-medium text-[var(--brand-primary)]">
              {isSingleSelected ? '单个操作' : '批量操作'}
            </span>
            <Button
              type="text"
              size="small"
              icon={<CloseOutlined />}
              onClick={clearSelection}
              className="!text-[var(--text-secondary)]"
            >
              取消选择
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {contextualActions}
            {renderSelectionActions?.(selectedRows, selectionHelpers)}
            {enableExportSelected && (
              <>
                {(contextualActions || renderSelectionActions) && (
                  <Divider type="vertical" className="!mx-0.5 !border-[var(--brand-border)]" />
                )}
                <Button
                  size="small"
                  icon={<DownloadOutlined />}
                  onClick={() => exportRowsAsCsv(selectedRows, columns, hiddenKeys, tableId)}
                >
                  导出已选
                </Button>
              </>
            )}
          </div>
        </div>
      )}

      {error && retryHandler ? (
        <div className="p-6">
          <DataUnavailable error={error} onRetry={retryHandler} compact />
        </div>
      ) : (
        <Table<T>
          {...tableProps}
          rowKey={rowKey}
          rowSelection={mergedRowSelection}
          columns={enhancedColumns}
          dataSource={filteredData}
          size={density}
          loading={loading}
          scroll={scroll ?? { x: 'max-content' }}
          pagination={mergedPagination}
        />
      )}
    </div>
  )
}
