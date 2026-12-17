'use client'

import { useMemo, useState, type Key } from 'react'
import { Alert, Button, Divider, Flex, Table, theme } from 'antd'
import type { TableColumnType, TableProps } from 'antd'
import { CloseOutlined, DownloadOutlined, FilterFilled, SearchOutlined } from '@ant-design/icons'
import { DataUnavailable } from '@/components/common/DataUnavailable'
import { useTablePreferences, type DataTableDensity } from '@/hooks/useTablePreferences'
import { DataTableFilterChips } from './DataTableFilterChips'
import { DataTableToolbar } from './DataTableToolbar'
import { FilterBar, type FilterBarSearchConfig } from './FilterBar'
import {
  NON_SORTABLE_KEYS,
  getByDataIndex,
  getColumnKey,
  resolveRecordKey,
  smartCompare,
} from './data-table/columns'
import { exportRowsAsCsv } from './data-table/csv'
import { ServerSelectFilterDropdown, ServerTextFilterDropdown } from './data-table/ColumnFilters'
import { buildAutoColumnFilter } from './data-table/autoColumnFilter'
import type { DataTableProps, DataTableSelectionHelpers } from './data-table/types'

export type { DataTableDensity }
export type {
  DataTableColumn,
  DataTableColumnFilter,
  DataTableColumnFilterOption,
  DataTableProps,
  DataTableSelectionHelpers,
} from './data-table/types'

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
  sortMode: sortModeProp,
  columnFilterMode: columnFilterModeProp,
  serverSide = false,
  keepSelectedAcrossPages = false,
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
  defaultDensity: _defaultDensity,
  borderedContainer = true,
  pagination,
  loading,
  scroll,
  rowKey,
  rowSelection,
  className = '',
  ...tableProps
}: DataTableProps<T>) {
  const { token } = theme.useToken()
  // 服务端语义开关只提供「未显式传值」时的默认值，显式 props 永远优先，因此不改变任何现有调用的行为
  const sortMode = sortModeProp ?? (serverSide ? 'server' : 'auto')
  const columnFilterMode = columnFilterModeProp ?? (serverSide ? 'manual' : 'auto')
  const [localKeyword, setLocalKeyword] = useState('')
  const [internalSelectedKeys, setInternalSelectedKeys] = useState<Key[]>([])

  // 列显隐按 tableId 落盘（localStorage），刷新后保持用户偏好
  const columnKeys = useMemo(() => columns.map((col, idx) => getColumnKey(col, idx)), [columns])
  const defaultHiddenKeys = useMemo(
    () =>
      columns.reduce<string[]>((acc, col, idx) => {
        if (col.defaultHidden) acc.push(getColumnKey(col, idx))
        return acc
      }, []),
    [columns],
  )
  // 行高密度已下线：全站表格统一标准行高，这里只持久化列显隐
  void _defaultDensity
  // 保留旧参数以兼容既有调用方；原生 Table 不再需要外层描边容器
  void borderedContainer
  const { hiddenKeys, toggleColumn, resetColumns } = useTablePreferences({
    tableId,
    columnKeys,
    defaultHiddenKeys,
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
    // 服务端分页：非当前页的行不在 dataSource 里，按当前页裁剪会导致翻页即丢选。
    // 仅在显式开启 keepSelectedAcrossPages 时改为「只去重、不裁剪」，默认行为保持不变。
    if (keepSelectedAcrossPages) {
      const seen = new Set<string>()
      const unique: Key[] = []
      rawKeys.forEach((k) => {
        const normalized = String(k)
        if (!seen.has(normalized)) {
          seen.add(normalized)
          unique.push(k)
        }
      })
      return unique
    }
    const validKeySet = new Set(
      filteredData.map((row, idx) => String(resolveRecordKey(row, rowKey, idx))),
    )
    return rawKeys.filter((k) => validKeySet.has(String(k)))
  }, [
    isControlledSelection,
    rowSelection?.selectedRowKeys,
    internalSelectedKeys,
    filteredData,
    rowKey,
    keepSelectedAcrossPages,
  ])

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
        // 跨页保留勾选时，必须让 antd 不因 dataSource 变化而丢弃不在当前页的 key
        preserveSelectedRowKeys: keepSelectedAcrossPages,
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
        filterLabel: _filterLabel,
        mono,
        defaultHidden: _defaultHidden,
        className: colClassName,
        onHeaderCell,
        ...rest
      } = col
      void _defaultHidden
      void _filterLabel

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
            <SearchOutlined style={{ color: isActive ? token.colorPrimary : undefined }} />
          ) : (
            <FilterFilled style={{ color: isActive ? token.colorPrimary : undefined }} />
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
        const autoFilter = buildAutoColumnFilter(col, sourceRows)
        if (autoFilter) {
          if (autoFilter.filters) resolvedFilters = autoFilter.filters
          if (autoFilter.filterSearch !== undefined) resolvedFilterSearch = autoFilter.filterSearch
          if (autoFilter.filterDropdown) resolvedFilterDropdown = autoFilter.filterDropdown
          if (autoFilter.filterIcon) resolvedFilterIcon = autoFilter.filterIcon
          if (autoFilter.onFilter) resolvedOnFilter = autoFilter.onFilter
        }
      }

      const mergedClassName = [colClassName, mono ? 'font-mono tabular-nums' : '']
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
        // 表头跟随列内容对齐：默认左对齐，数字列（align=right）右对齐，居中列居中（DESIGN.md §5.3）
        onHeaderCell: (column) => {
          const base = onHeaderCell?.(column)
          const headerAlign = rest.align === 'right' ? 'right' : rest.align === 'center' ? 'center' : 'left'
          return {
            ...base,
            style: { textAlign: headerAlign, whiteSpace: 'nowrap', ...base?.style },
          }
        },
      })
    })

    return result
  }, [columns, dataSource, hiddenKeys, sortMode, columnFilterMode, token.colorPrimary])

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
    <DataTableToolbar
      toolbarExtra={toolbarExtra}
      onRefresh={onRefresh}
      loading={Boolean(loading)}
      showTools={showTools}
      configurableColumns={configurableCols}
      hiddenKeys={hiddenKeys}
      onToggleColumn={toggleColumn}
      onResetColumns={resetColumns}
    />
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
  // 跨页勾选时，选中的 key 里有一部分不在当前页，工具栏与导出只能作用于可见行，需显式说明
  const selectionSpansPages = keepSelectedAcrossPages && selectedRows.length < activeSelectedKeys.length
  // 单个/批量判定按「当前页可见的选中行数」，跨页时文案必须点明操作范围只到本页
  const selectionActionLabel = isSingleSelected ? '单个操作' : '批量操作'
  const selectionSummary = selectionSpansPages
    ? `已选 ${activeSelectedKeys.length} 项（本页 ${selectedRows.length} 项）· 操作范围：本页 · ${selectionActionLabel}`
    : `已选 ${selectedRows.length} 项 · ${selectionActionLabel}`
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
      className={`overflow-hidden rounded-[var(--radius-panel)] border border-[var(--color-hairline)] bg-[var(--bg-surface)] ${className}`}
    >
      {hasToolbar && (
        <div className="px-4 py-3">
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
            <DataTableFilterChips chips={activeColumnFilters} onResetAll={onResetFilters} />
          )}
        </div>
      )}

      {hasSelectionBar &&
        (selectedRows.length > 0 || (keepSelectedAcrossPages && activeSelectedKeys.length > 0)) && (
        <div role="region" aria-label="已选行操作栏" className="px-4 pt-3">
          <Alert
            type="info"
            showIcon
            message={
              <span>{selectionSummary}</span>
            }
            action={
              <Flex align="center" gap={8} wrap>
                <Button type="text" size="small" icon={<CloseOutlined />} onClick={clearSelection}>
                  取消选择
                </Button>
                {contextualActions}
                {renderSelectionActions?.(selectedRows, selectionHelpers)}
                {enableExportSelected && selectedRows.length > 0 && (
                  <>
                    {(contextualActions || renderSelectionActions) && <Divider type="vertical" />}
                    <Button
                      size="small"
                      icon={<DownloadOutlined />}
                      onClick={() => exportRowsAsCsv(selectedRows, columns, hiddenKeys, tableId)}
                    >
                      {selectionSpansPages ? '导出已选（本页）' : '导出已选'}
                    </Button>
                  </>
                )}
              </Flex>
            }
          />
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
          size="middle"
          loading={loading}
          scroll={scroll ?? { x: 'max-content' }}
          pagination={mergedPagination}
        />
      )}
    </div>
  )
}