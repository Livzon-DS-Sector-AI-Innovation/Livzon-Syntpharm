import { Tag, Typography } from 'antd'
import type { ColumnsType } from 'antd/es/table'

import { UserLabel } from '@/components/common/UserAvatar'
import type { InboundRecord } from '@/types/warehouse'

const { Text } = Typography

const STATUS_META: Record<string, { color: string; label: string }> = {
  inbound: { color: 'success', label: '已入库' },
  void: { color: 'default', label: '已作废' },
}

const QUALITY_STATUS_META: Record<string, string> = {
  合格: 'success',
  放行: 'success',
  免检: 'processing',
  待验: 'warning',
  不合格: 'error',
  过效期: 'error',
  项目停止: 'default',
}

// 常用列：默认精简视图，避免 20 列必须横向拖动才能看全
export const COMPACT_KEYS = [
  'inbound_date',
  'material_name',
  'internal_batch_no',
  'quantity',
  'batch_balance',
  'supplier_name',
  'quality_status',
  'status',
]

function formatDate(value?: string | null): string {
  if (!value) return '—'
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return value
  return parsed.toLocaleDateString('zh-CN')
}

/**
 * 文本单元格统一两行截断：行高由表格样式固定为两行，
 * 超出部分省略，避免长物料名/供应商名把行撑得参差不齐
 */
function text(value?: string | null) {
  if (!value) return '—'
  return (
    <span className="line-clamp-2 break-words" title={value}>
      {value}
    </span>
  )
}

function formatNumber(value?: number | null): string {
  if (value === null || value === undefined) return '—'
  return Number.isInteger(value) ? String(value) : value.toFixed(2)
}

// 列顺序与飞书「原料入库管理」多维表保持一致，方便两边逐行核对
export const ALL_COLUMNS: ColumnsType<InboundRecord> = [
  {
    title: '入库日期',
    dataIndex: 'inbound_date',
    key: 'inbound_date',
    width: 110,
    fixed: 'left',
    render: (value: string | null) => formatDate(value),
  },
  {
    title: '物料名称',
    dataIndex: 'material_name',
    key: 'material_name',
    width: 200,
    render: (value: string | null) => text(value),
  },
  {
    title: '物料代码',
    dataIndex: 'material_code',
    key: 'material_code',
    width: 100,
    render: (value: string | null) => text(value),
  },
  {
    title: '批号',
    dataIndex: 'internal_batch_no',
    key: 'internal_batch_no',
    width: 130,
    render: (value: string) => <Text code>{value}</Text>,
  },
  {
    title: '供应商批号',
    dataIndex: 'supplier_batch_no',
    key: 'supplier_batch_no',
    width: 130,
    render: (value: string | null) => text(value),
  },
  {
    title: '规格',
    dataIndex: 'spec',
    key: 'spec',
    width: 120,
    render: (value: string | null) => text(value),
  },
  {
    title: '数量（kg)',
    dataIndex: 'quantity',
    key: 'quantity',
    width: 110,
    render: (value: number | null) => formatNumber(value),
  },
  {
    title: '单位',
    dataIndex: 'unit',
    key: 'unit',
    width: 70,
    render: (value: string | null) => text(value),
  },
  {
    title: '批结存量',
    dataIndex: 'batch_balance',
    key: 'batch_balance',
    width: 110,
    render: (value: number | null) => formatNumber(value),
  },
  {
    title: '供应商',
    dataIndex: 'supplier_name',
    key: 'supplier_name',
    width: 190,
    render: (value: string | null) => text(value),
  },
  {
    title: '生产商',
    dataIndex: 'producer_name',
    key: 'producer_name',
    width: 190,
    render: (value: string | null) => text(value),
  },
  {
    title: '生产日期',
    dataIndex: 'production_date',
    key: 'production_date',
    width: 110,
    render: (value: string | null) => formatDate(value),
  },
  {
    title: '有效期至',
    dataIndex: 'expiry_date',
    key: 'expiry_date',
    width: 110,
    render: (value: string | null) => formatDate(value),
  },
  {
    title: '复验期至',
    dataIndex: 'retest_date',
    key: 'retest_date',
    width: 110,
    render: (value: string | null) => formatDate(value),
  },
  {
    title: '所属',
    dataIndex: 'belongs_to',
    key: 'belongs_to',
    width: 100,
    render: (value: string | null) => text(value),
  },
  {
    title: '物态',
    dataIndex: 'material_attribute',
    key: 'material_attribute',
    width: 90,
    render: (value: string | null) => text(value),
  },
  {
    title: '质量状态',
    dataIndex: 'quality_status',
    key: 'quality_status',
    width: 100,
    render: (value: string | null) =>
      value ? <Tag color={QUALITY_STATUS_META[value] ?? 'default'}>{value}</Tag> : '—',
  },
  {
    title: '操作人',
    dataIndex: 'operator_name',
    key: 'operator_name',
    width: 120,
    // 人名必须左侧带头像（frontend/AGENTS.md「人员展示」）；无头像地址时组件用首字兜底
    render: (value: string | null) => <UserLabel name={value} avatarSize={22} />,
  },
  {
    title: '台账状态',
    dataIndex: 'status',
    key: 'status',
    width: 100,
    fixed: 'right',
    render: (value: string) => {
      const meta = STATUS_META[value] ?? { color: 'default', label: value }
      return <Tag color={meta.color}>{meta.label}</Tag>
    },
  },
]

export const ALL_KEYS = ALL_COLUMNS.map((column) => String(column.key))

/** 列设置复选框选项，顺序与表头一致 */
export const COLUMN_OPTIONS = ALL_COLUMNS.map((column) => ({
  value: String(column.key),
  label: String(column.title),
}))