'use client'

import { Button } from 'antd'
import { EditOutlined, EyeOutlined } from '@ant-design/icons'
import {
  WorkOrder,
  WorkOrderStatus,
  WorkOrderPriority,
  WorkOrderType,
} from '@/types/equipment/generated-bridge'
import { useEquipmentStore } from '@/stores/equipment'
import {
  DataTable,
  StatusBadge,
  type DataTableColumn,
  type StatusTone,
} from '@/components/ui'

const STATUS_TONE: Record<WorkOrderStatus, StatusTone> = {
  待处理: 'error',
  已指派: 'brand',
  执行中: 'warning',
  维修中: 'warning',
  待验收: 'warning',
  已完成: 'success',
  已关闭: 'neutral',
}

const PRIORITY_TONE: Record<WorkOrderPriority, StatusTone> = {
  紧急: 'error',
  高: 'warning',
  中: 'brand',
  低: 'neutral',
}

const STATUS_OPTIONS = Object.keys(STATUS_TONE).map((v) => ({ label: v, value: v }))
const PRIORITY_OPTIONS: { label: string; value: WorkOrderPriority }[] = [
  { label: '紧急', value: '紧急' },
  { label: '高', value: '高' },
  { label: '中', value: '中' },
  { label: '低', value: '低' },
]
const TYPE_OPTIONS: { label: string; value: WorkOrderType }[] = [
  { label: '故障维修', value: '故障维修' },
  { label: '计划维护', value: '计划维护' },
  { label: '巡检', value: '巡检' },
  { label: '校准', value: '校准' },
  { label: '异常处理', value: '异常处理' },
  { label: '日常维护', value: '日常维护' },
]

interface Props {
  onRefresh?: () => void
}

export function WorkOrderTable({ onRefresh }: Props) {
  const {
    workOrders,
    workOrderTotal,
    workOrderPage,
    workOrderPageSize,
    workOrderLoading,
    workOrderStatusFilter,
    workOrderPriorityFilter,
    workOrderTypeFilter,
    setWorkOrderPage,
    setWorkOrderPageSize,
    setWorkOrderStatusFilter,
    setWorkOrderPriorityFilter,
    setWorkOrderTypeFilter,
    openWorkOrderDrawer,
    openWorkOrderDetail,
  } = useEquipmentStore()

  const columns: DataTableColumn<WorkOrder>[] = [
    {
      title: '工单号',
      dataIndex: 'work_order_no',
      key: 'work_order_no',
      width: 160,
      fixed: 'left',
      mono: true,
    },
    {
      title: '设备名称',
      dataIndex: 'equipment_name',
      key: 'equipment_name',
      width: 150,
      ellipsis: true,
      render: (t: string | null) => t || '—',
    },
    {
      title: '工单类型',
      dataIndex: 'order_type',
      key: 'order_type',
      width: 112,
      columnFilter: {
        type: 'select',
        options: TYPE_OPTIONS,
        value: workOrderTypeFilter || undefined,
        onChange: (v) => setWorkOrderTypeFilter(v !== undefined ? (String(v) as WorkOrderType) : ''),
      },
      render: (t: WorkOrderType) => {
        const tone: StatusTone =
          t === '故障维修' || t === '异常处理'
            ? 'warning'
            : t === '日常维护'
              ? 'info'
              : 'brand'
        return (
          <StatusBadge tone={tone} hideDot>
            {t}
          </StatusBadge>
        )
      },
    },
    {
      title: '优先级',
      dataIndex: 'priority',
      key: 'priority',
      width: 96,
      columnFilter: {
        type: 'select',
        options: PRIORITY_OPTIONS,
        value: workOrderPriorityFilter || undefined,
        onChange: (v) => setWorkOrderPriorityFilter(v !== undefined ? (String(v) as WorkOrderPriority) : ''),
      },
      render: (p: WorkOrderPriority) => (
        <StatusBadge tone={PRIORITY_TONE[p] ?? 'neutral'}>{p}</StatusBadge>
      ),
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 108,
      columnFilter: {
        type: 'select',
        options: STATUS_OPTIONS,
        value: workOrderStatusFilter || undefined,
        onChange: (v) => setWorkOrderStatusFilter(v !== undefined ? (String(v) as WorkOrderStatus) : ''),
      },
      render: (s: WorkOrderStatus) => (
        <StatusBadge tone={STATUS_TONE[s] ?? 'neutral'}>{s}</StatusBadge>
      ),
    },
    {
      title: '故障描述',
      dataIndex: 'fault_description',
      key: 'fault_description',
      width: 220,
      ellipsis: true,
      render: (t: string | null) => t || '—',
    },
    {
      title: '报修时间',
      dataIndex: 'reported_at',
      key: 'reported_at',
      width: 170,
      mono: true,
      render: (t: string) => (t ? new Date(t).toLocaleString('zh-CN') : '—'),
    },
    {
      title: '维修耗时',
      dataIndex: 'actual_duration',
      key: 'actual_duration',
      width: 108,
      mono: true,
      render: (d: number | null) => {
        if (d === null || d === undefined) return '—'
        if (d < 60) return `${d}分钟`
        const h = Math.floor(d / 60)
        const m = d % 60
        return m > 0 ? `${h}小时${m}分` : `${h}小时`
      },
    },
  ]

  return (
    <DataTable<WorkOrder>
      tableId="equipment-work-orders"
      columns={columns}
      dataSource={workOrders}
      rowKey="id"
      defaultDensity="small"
      columnFilterMode="manual"
      loading={workOrderLoading}
      onRefresh={onRefresh}
      onResetFilters={() => {
        setWorkOrderStatusFilter('')
        setWorkOrderPriorityFilter('')
        setWorkOrderTypeFilter('')
      }}
      selectable
      renderSingleActions={(record) => (
        <>
          <Button
            size="small"
            type="primary"
            icon={<EyeOutlined />}
            onClick={() => openWorkOrderDetail(record)}
          >
            详情
          </Button>
          {record.status === '待处理' && (
            <Button
              size="small"
              icon={<EditOutlined />}
              onClick={() => openWorkOrderDrawer(record)}
            >
              编辑
            </Button>
          )}
        </>
      )}
      pagination={{
        current: workOrderPage,
        pageSize: workOrderPageSize,
        total: workOrderTotal,
        showQuickJumper: true,
        onChange: (p, s) => {
          if (s !== workOrderPageSize) {
            setWorkOrderPageSize(s)
          } else {
            setWorkOrderPage(p)
          }
        },
      }}
    />
  )
}
