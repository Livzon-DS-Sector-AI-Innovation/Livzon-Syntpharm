'use client'

import { useAppError } from '@/components/common/AppErrorProvider'
import { useState } from 'react'
import { Button } from 'antd'
import dayjs from 'dayjs'
import { EditOutlined, DeleteOutlined, ToolOutlined, EyeOutlined } from '@ant-design/icons'
import { Equipment, EquipmentStatus } from '@/types/equipment/generated-bridge'
import { useEquipmentStore } from '@/stores/equipment'
import { deleteEquipment, batchDeleteEquipments } from '@/actions/equipment'
import type { SorterResult, TablePaginationConfig } from 'antd/es/table/interface'
import {
  DEFAULT_EQUIPMENT_SORT_BY,
  DEFAULT_EQUIPMENT_SORT_ORDER,
  type EquipmentSortBy,
  type EquipmentSortOrder,
  type EquipmentUrlState,
} from '@/lib/api/equipment-query'
import { SORT_BY_LABEL, sortableColumnKey } from './sorting'
import { EquipmentDetailDrawer } from './EquipmentDetailDrawer'
import { StatusBadge } from './StatusBadge'
import { DataTable, type DataTableColumn } from '@/components/ui'

interface EquipmentTableProps {
  /** 台账数据由父组件的 React Query 提供 */
  equipments: Equipment[]
  onRefreshStatistics?: () => void
  onRefresh?: () => void
  loading?: boolean
  page: number
  pageSize: number
  sortBy: EquipmentSortBy
  sortOrder: EquipmentSortOrder
  /** 排序与分页写回 URL（唯一来源） */
  onQueryChange: (patch: Partial<EquipmentUrlState>) => void
  /** 列配置：从父组件受控，避免工具栏里的按钮与表内 modal 状态分散 */
  visibleColumns: string[]
  onVisibleColumnsChange?: (cols: string[]) => void
}

const monoCell = () => ({ className: 'equipment-cell-mono' })

export function EquipmentTable({
  equipments,
  loading = false,
  page,
  pageSize,
  sortBy,
  sortOrder,
  onQueryChange,
  onRefreshStatistics,
  onRefresh,
  visibleColumns,
}: EquipmentTableProps) {
  const { message, modal } = useAppError()
  const { openEquipmentDrawer, openRepairDrawer } = useEquipmentStore()

  const [detailOpen, setDetailOpen] = useState(false)
  const [detailEquipment, setDetailEquipment] = useState<Equipment | null>(null)

  const sorterProps = (key: string) => {
    const columnSortBy = sortableColumnKey(key)
    if (!columnSortBy) return {}
    return {
      sorter: true as const,
      sortOrder:
        columnSortBy === sortBy
          ? sortOrder === 'asc'
            ? ('ascend' as const)
            : ('descend' as const)
          : null,
    }
  }

  const handleTableChange = (
    pagination: TablePaginationConfig,
    _filters: unknown,
    sorter: SorterResult<Equipment> | SorterResult<Equipment>[],
  ) => {
    const info = Array.isArray(sorter) ? sorter[0] : sorter
    const columnKey = String(info?.columnKey ?? info?.field ?? '')
    const nextSortBy = info?.order ? sortableColumnKey(columnKey) : undefined
    const nextSortOrder: EquipmentSortOrder | undefined =
      info?.order === 'ascend' ? 'asc' : info?.order === 'descend' ? 'desc' : undefined

    if (nextSortBy && nextSortOrder && (nextSortBy !== sortBy || nextSortOrder !== sortOrder)) {
      onQueryChange({ sort_by: nextSortBy, sort_order: nextSortOrder })
      return
    }
    if (!info?.order && (sortBy !== DEFAULT_EQUIPMENT_SORT_BY || sortOrder !== DEFAULT_EQUIPMENT_SORT_ORDER)) {
      onQueryChange({ sort_by: DEFAULT_EQUIPMENT_SORT_BY, sort_order: DEFAULT_EQUIPMENT_SORT_ORDER })
      return
    }
    onQueryChange({ page: pagination.current ?? page, page_size: pagination.pageSize ?? pageSize })
  }

  const handleBatchDelete = (records: Equipment[], clearSelection: () => void) => {
    if (records.length === 0) return
    modal.confirm({
      title: `确认删除 ${records.length} 台设备？`,
      content: '此操作不可恢复，请谨慎操作',
      okText: '确认删除',
      okType: 'danger',
      cancelText: '取消',
      onOk: async () => {
        try {
          await batchDeleteEquipments(records.map((r) => r.id))
          message.success(`成功删除 ${records.length} 台设备`)
          clearSelection()
          onRefresh?.()
          onRefreshStatistics?.()
        } catch {
          message.error('批量删除失败')
        }
      },
    })
  }

  const handleDelete = (record: Equipment, clearSelection: () => void) => {
    modal.confirm({
      title: '确认删除',
      content: `确定要删除设备 "${record.name}" 吗？`,
      okText: '确认',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await deleteEquipment(record.id)
          message.success('删除设备成功')
          clearSelection()
          onRefresh?.()
          onRefreshStatistics?.()
        } catch (error: unknown) {
          message.error((error instanceof Error ? error.message : null) || '删除设备失败')
        }
      },
    })
  }

  const columns: DataTableColumn<Equipment>[] = [
    {
      title: SORT_BY_LABEL.asset_no,
      dataIndex: 'asset_no',
      key: 'asset_no',
      width: 140,
      fixed: 'start',
      onCell: monoCell,
      ...sorterProps('asset_no'),
    },
    {
      title: '标签号',
      dataIndex: 'label_no',
      key: 'label_no',
      width: 120,
      onCell: monoCell,
      render: (v: string | null) => v || '—',
    },
    {
      title: '设备位号',
      dataIndex: 'equipment_tag',
      key: 'equipment_tag',
      width: 120,
      onCell: monoCell,
      render: (v: string | null) => v || '—',
    },
    {
      title: SORT_BY_LABEL.name,
      dataIndex: 'name',
      key: 'name',
      width: 180,
      fixed: 'start',
      ellipsis: true,
      ...sorterProps('name'),
    },
    {
      title: '设备分类',
      dataIndex: 'equipment_class',
      key: 'equipment_class',
      width: 100,
      render: (v: string) => (v ? `${v}类` : '—'),
    },
    {
      title: '设备位置',
      dataIndex: 'location_text',
      key: 'location_text',
      width: 150,
      render: (v: string | null) => v || '—',
    },
    {
      title: SORT_BY_LABEL.department_name,
      dataIndex: 'department_name',
      key: 'department',
      width: 120,
      render: (v: string | null) => v || '—',
      ...sorterProps('department'),
    },
    {
      title: '负责人',
      dataIndex: 'responsible_person_name',
      key: 'responsible',
      width: 100,
      render: (v: string | null) => v || '—',
    },
    {
      title: SORT_BY_LABEL.status,
      dataIndex: 'status',
      key: 'status',
      width: 100,
      render: (s: EquipmentStatus) => <StatusBadge status={s} />,
      ...sorterProps('status'),
    },
    {
      title: '资产类别说明',
      dataIndex: 'category_description',
      key: 'category_description',
      width: 140,
      ellipsis: true,
      render: (v: string | null) => v || '—',
    },
    { title: '型号', dataIndex: 'model', key: 'model', width: 140, ellipsis: true },
    { title: '制造商', dataIndex: 'manufacturer', key: 'manufacturer', width: 140, ellipsis: true },
    { title: '供应商', dataIndex: 'supplier', key: 'supplier', width: 150, ellipsis: true },
    {
      title: SORT_BY_LABEL.commissioning_date,
      dataIndex: 'commissioning_date',
      key: 'commissioning_date',
      width: 120,
      onCell: monoCell,
      ...sorterProps('commissioning_date'),
    },
    {
      title: SORT_BY_LABEL.current_cost,
      dataIndex: 'current_cost',
      key: 'current_cost',
      width: 120,
      align: 'right',
      onCell: monoCell,
      render: (v: number | null) => (v ? `¥${v.toLocaleString()}` : '—'),
      ...sorterProps('current_cost'),
    },
    {
      title: SORT_BY_LABEL.book_value,
      dataIndex: 'book_value',
      key: 'book_value',
      width: 120,
      align: 'right',
      onCell: monoCell,
      render: (v: number | null) => (v ? `¥${v.toLocaleString()}` : '—'),
      ...sorterProps('book_value'),
    },
    {
      title: '报废状态',
      dataIndex: 'scrap_status',
      key: 'scrap_status',
      width: 100,
      render: (v: string | null) => v || '—',
    },
    { title: '报废时间', dataIndex: 'scrap_time', key: 'scrap_time', width: 120, onCell: monoCell },
    {
      title: '数量',
      dataIndex: 'technical_params',
      key: 'quantity',
      width: 80,
      align: 'right',
      onCell: monoCell,
      render: (params: Record<string, unknown> | null) => {
        if (!params || typeof params !== 'object') return '—'
        const quantity = (params as Record<string, unknown>)['数量']
        return quantity ?? '—'
      },
    },
    {
      title: SORT_BY_LABEL.created_at,
      dataIndex: 'created_at',
      key: 'created_at',
      width: 160,
      onCell: monoCell,
      render: (v: string | null) => (v ? dayjs(v).format('YYYY-MM-DD HH:mm') : '—'),
      ...sorterProps('created_at'),
    },
  ]

  const filteredColumns = columns.filter((col) => {
    return visibleColumns.length === 0 || visibleColumns.includes(col.key as string)
  })

  const fadeKey = `${sortBy}-${sortOrder}-${page}`

  return (
    <div className="equipment-ledger">
      <div key={fadeKey}>
        <DataTable<Equipment>
          tableId="equipment-assets-ledger"
          columns={filteredColumns}
          dataSource={equipments}
          rowKey="id"
          sortMode="server"
          columnFilterMode="manual"
          defaultDensity="small"
          showTools={false}
          borderedContainer={false}
          loading={loading}
          scroll={{ x: 'max-content', y: '100%' }}
          onChange={handleTableChange}
          pagination={false}
          selectable
          renderSingleActions={(record, { clearSelection }) => (
            <>
              <Button
                size="small"
                type="primary"
                icon={<EyeOutlined />}
                onClick={() => {
                  setDetailEquipment(record)
                  setDetailOpen(true)
                }}
              >
                详情
              </Button>
              <Button
                size="small"
                icon={<ToolOutlined />}
                onClick={() => openRepairDrawer(record.id)}
              >
                报修
              </Button>
              <Button
                size="small"
                icon={<EditOutlined />}
                onClick={() => openEquipmentDrawer(record)}
              >
                编辑
              </Button>
              <Button
                size="small"
                danger
                icon={<DeleteOutlined />}
                onClick={() => handleDelete(record, clearSelection)}
              >
                删除
              </Button>
            </>
          )}
          renderBatchActions={(records, { clearSelection }) => (
            <Button
              size="small"
              danger
              icon={<DeleteOutlined />}
              onClick={() => handleBatchDelete(records, clearSelection)}
            >
              批量删除 ({records.length})
            </Button>
          )}
        />
      </div>
      <EquipmentDetailDrawer
        open={detailOpen}
        equipment={detailEquipment}
        categoryName={detailEquipment?.category_names || ''}
        locationName={detailEquipment?.location_name || ''}
        onClose={() => {
          setDetailOpen(false)
          setDetailEquipment(null)
        }}
      />
    </div>
  )
}
