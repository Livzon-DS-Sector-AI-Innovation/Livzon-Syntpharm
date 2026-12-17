import type { ReactNode } from 'react'
import type { TableColumnType, TableProps } from 'antd'
import type { DataTableDensity } from '@/hooks/useTablePreferences'
import type { FilterBarSearchConfig, FilterFieldConfig } from '../FilterBar'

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
  /** 排序模式：auto = 自动为未配置 sorter 的列注入智能本地排序；server = 透传后端排序。未传时由 `serverSide` 决定默认值 */
  sortMode?: 'auto' | 'server'
  /** 列头筛选模式：auto = 自动为数据列提供列头枚举/文本筛选；manual = 仅对显式 filterable:true 的列启用。未传时由 `serverSide` 决定默认值 */
  columnFilterMode?: 'auto' | 'manual'
  /**
   * 服务端分页/排序语义开关（默认 false，行为与历史完全一致）。
   *
   * 为 true 时只改**默认值**：未显式传 `sortMode` 则按 `'server'`（不再注入本地排序）、
   * 未显式传 `columnFilterMode` 则按 `'manual'`（不再注入本地列头筛选）。
   * 显式传入的 `sortMode` / `columnFilterMode` 永远优先。
   *
   * 用途：数据来自后端分页接口时，本地排序/筛选只作用于当前页，会误导用户。
   */
  serverSide?: boolean
  /**
   * 服务端分页下跨页保留勾选（默认 false，行为与历史完全一致）。
   *
   * 为 false 时，勾选会按当前 `dataSource` 裁剪（翻页即丢弃不在本页的 key）；
   * 为 true 时不再裁剪，只做去重，`selectedRowKeys` 由调用方跨页累积。
   *
   * **注意**：`renderSingleActions` / `renderBatchActions` / `renderSelectionActions`
   * 与内置「导出已选」只能拿到**当前页可见行**（`dataSource` 里没有翻页前的行）。
   * 需要跨页全量操作时，请自行受控 `rowSelection.selectedRowKeys` 并在回调里按 key 处理。
   */
  keepSelectedAcrossPages?: boolean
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
  /** 是否显示右上角列配置工具，默认 true */
  showTools?: boolean
  /**
   * @deprecated 行高密度已下线，全站表格统一标准行高；该参数被忽略，仅为兼容历史调用保留。
   */
  defaultDensity?: DataTableDensity
  /** 是否包裹统一圆角表面容器，默认 true */
  borderedContainer?: boolean
  className?: string
}