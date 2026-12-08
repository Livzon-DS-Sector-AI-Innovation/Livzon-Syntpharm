'use client'

import { useAppError } from '@/components/common/AppErrorProvider'
import { useCallback } from 'react'
import { Button } from 'antd'
import { EditOutlined, DeleteOutlined } from '@ant-design/icons'
import {
  DataTable,
  StatusBadge,
  type DataTableColumn,
  type StatusTone,
} from '@/components/ui'
import { EnergyDeviceConfig, EnergyType } from '@/types/energy'
import { useEnergyStore } from '@/stores/energy'
import { deleteEnergyDevice } from '@/actions/energy'

const ENERGY_TYPE_META: Record<EnergyType, { label: string; tone: StatusTone }> = {
  electricity: { label: '电力', tone: 'brand' },
  water: { label: '水', tone: 'success' },
  steam: { label: '蒸汽', tone: 'warning' },
  natural_gas: { label: '天然气', tone: 'info' },
}

const MONITOR_META: Record<string, { label: string; tone: StatusTone }> = {
  normal: { label: '普通', tone: 'neutral' },
  important: { label: '重要', tone: 'warning' },
  urgent: { label: '紧急', tone: 'error' },
}

interface DeviceTableProps {
  data: EnergyDeviceConfig[]
  loading?: boolean
  total?: number
  onRefresh: () => void
}

export function DeviceTable({
  data,
  loading = false,
  total = 0,
  onRefresh,
}: DeviceTableProps) {
  const { message, modal } = useAppError()
  const { deviceFilters, setDeviceFilters, openDeviceDrawer } = useEnergyStore()

  const handleDelete = useCallback(
    (record: EnergyDeviceConfig) => {
      modal.confirm({
        title: '确认删除',
        content: `确定要删除数据源 "${record.device_name}" 吗？`,
        okText: '确认',
        cancelText: '取消',
        okButtonProps: { danger: true },
        onOk: async () => {
          try {
            await deleteEnergyDevice(record.id)
            message.success('删除成功')
            onRefresh()
          } catch (error: unknown) {
            message.error((error instanceof Error ? error.message : null) || '删除失败')
          }
        },
      })
    },
    [modal, message, onRefresh],
  )

  const columns: DataTableColumn<EnergyDeviceConfig>[] = [
    {
      title: '数据源名称',
      dataIndex: 'device_name',
      key: 'device_name',
      width: 180,
      ellipsis: true,
    },
    {
      title: '平台编码',
      dataIndex: 'platform_device_code',
      key: 'platform_device_code',
      width: 200,
      ellipsis: true,
      mono: true,
    },
    {
      title: '能源类型',
      dataIndex: 'energy_type',
      key: 'energy_type',
      width: 100,
      filterLabel: (v) => ENERGY_TYPE_META[v as EnergyType]?.label ?? v,
      columnFilter: {
        type: 'select',
        options: [
          { label: '电力', value: 'electricity' },
          { label: '水', value: 'water' },
          { label: '蒸汽', value: 'steam' },
          { label: '天然气', value: 'natural_gas' },
        ],
        value: deviceFilters.energy_type,
        onChange: (v) =>
          setDeviceFilters({ energy_type: v !== undefined ? (String(v) as EnergyType) : undefined, page: 1 }),
      },
      render: (type: EnergyType) => {
        const meta = ENERGY_TYPE_META[type] || { label: type, tone: 'neutral' as StatusTone }
        return <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
      },
    },
    {
      title: '车间',
      dataIndex: 'workshop',
      key: 'workshop',
      width: 120,
      ellipsis: true,
    },
    {
      title: '间隔',
      dataIndex: 'collection_interval',
      key: 'collection_interval',
      width: 90,
      align: 'right',
      mono: true,
      render: (v: number) => `${v} min`,
    },
    {
      title: '监控级别',
      dataIndex: 'monitor_level',
      key: 'monitor_level',
      width: 96,
      render: (level: string) => {
        const meta = MONITOR_META[level] || MONITOR_META.normal
        return <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
      },
    },
    {
      title: '状态',
      dataIndex: 'is_enabled',
      key: 'is_enabled',
      width: 90,
      filterLabel: (v) => (v === 'true' ? '启用' : '禁用'),
      columnFilter: {
        type: 'select',
        options: [
          { label: '启用', value: 'true' },
          { label: '禁用', value: 'false' },
        ],
        value: deviceFilters.is_enabled === undefined ? undefined : String(deviceFilters.is_enabled),
        onChange: (v) =>
          setDeviceFilters({
            is_enabled: v === undefined ? undefined : String(v) === 'true',
            page: 1,
          }),
      },
      render: (enabled: boolean) => (
        <StatusBadge tone={enabled ? 'success' : 'neutral'}>
          {enabled ? '启用' : '禁用'}
        </StatusBadge>
      ),
    },
  ]

  return (
    <DataTable<EnergyDeviceConfig>
      tableId="energy-devices"
      rowKey="id"
      columns={columns}
      dataSource={data}
      loading={loading}
      columnFilterMode="manual"
      onRefresh={onRefresh}
      selectable
      renderSingleActions={(record) => (
        <>
          <Button
            size="small"
            type="primary"
            icon={<EditOutlined />}
            onClick={() => openDeviceDrawer('edit', record.id)}
          >
            编辑
          </Button>
          <Button
            size="small"
            danger
            icon={<DeleteOutlined />}
            onClick={() => handleDelete(record)}
          >
            删除
          </Button>
        </>
      )}
      search={{
        value: deviceFilters.keyword ?? '',
        onChange: (val) => setDeviceFilters({ keyword: val || undefined, page: 1 }),
        placeholder: '搜索数据源名称',
      }}
      onResetFilters={() =>
        setDeviceFilters({
          keyword: undefined,
          energy_type: undefined,
          is_enabled: undefined,
          page: 1,
        })
      }
      pagination={{
        current: deviceFilters.page || 1,
        pageSize: deviceFilters.page_size || 10,
        total,
        onChange: (page, page_size) => setDeviceFilters({ page, page_size }),
      }}
    />
  )
}
