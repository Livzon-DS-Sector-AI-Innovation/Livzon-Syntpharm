'use client'

import { useState } from 'react'
import { Button, DatePicker, Popconfirm, Space } from 'antd'
import { DeleteOutlined, ExportOutlined } from '@ant-design/icons'
import { useQuery } from '@tanstack/react-query'
import {
  DataTable,
  PageContainer,
  PageHeader,
  StatusBadge,
  type DataTableColumn,
} from '@/components/ui'
import { useAppError } from '@/components/common/AppErrorProvider'
import {
  getMergedPressureRecords,
  deleteMergedRow,
  batchDeleteMergedRows,
  exportByArea,
} from '@/actions/pressure'
import { AREA_OPTIONS } from '@/types/pressure'
import type { MergedPressureRow } from '@/types/pressure'
import {
  PRESSURE_AUDIT_STATUS,
  PRESSURE_INPUT_TYPE,
  PRESSURE_VALUE_STATE,
  productionStatusMeta,
} from '@/lib/production/status-map'
import dayjs from 'dayjs'
import { unwrapPaginated } from '@/lib/api/envelope'
import { queryKeys } from '@/lib/query/keys'
import { useListRefresh } from '@/hooks/useListRefresh'

const { RangePicker } = DatePicker

/** 时段压差相对标准值的超差阈值（Pa），与业务判定一致 */
const DEVIATION_THRESHOLD = 5

export function PressureRecordsPageClient() {
  const { message } = useAppError()
  const invalidateKeys = useListRefresh()
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [area, setArea] = useState<string>()
  const [pointId, setPointId] = useState<string>()
  const [dateRange, setDateRange] = useState<[dayjs.Dayjs, dayjs.Dayjs] | null>(null)
  const [selectedRowKeys, setSelectedRowKeys] = useState<React.Key[]>([])

  const { data: recordsData, isLoading: loading } = useQuery({
    queryKey: queryKeys.pressureRecordsMerged({
      page,
      page_size: pageSize,
      area,
      pointId,
      dateRange: dateRange ? [dateRange[0].toISOString(), dateRange[1].toISOString()] : null,
    }),
    queryFn: async () => {
      const params: Record<string, unknown> = { page, page_size: pageSize }
      if (area) params.area = area
      if (pointId) params.point_id = pointId
      if (dateRange) {
        params.start_date = dateRange[0].startOf('day').toISOString()
        params.end_date = dateRange[1].endOf('day').toISOString()
      }
      return unwrapPaginated<MergedPressureRow>(await getMergedPressureRecords(params))
    },
  })

  const records = recordsData?.items ?? []
  const total = recordsData?.total || 0

  const handleDelete = async (record: MergedPressureRow) => {
    const res = await deleteMergedRow({ point_id: record.point_id, date: record.date })
    if (res.code === 200) {
      message.success('删除成功')
      invalidateKeys([queryKeys.pressureRecordsMerged()])
    } else {
      message.error('删除失败')
    }
  }

  const handleBatchDelete = async (rows: MergedPressureRow[]) => {
    const res = await batchDeleteMergedRows(
      rows.map((record) => ({ point_id: record.point_id, date: record.date })),
    )
    if (res.code === 200) {
      message.success(`成功删除 ${res.data?.success_count || 0} 条`)
      setSelectedRowKeys([])
      invalidateKeys([queryKeys.pressureRecordsMerged()])
    }
  }

  const handleExport = async () => {
    const params: Record<string, unknown> = {}
    if (area) params.area = area
    if (dateRange) {
      params.start_date = dateRange[0].startOf('day').toISOString()
      params.end_date = dateRange[1].endOf('day').toISOString()
    }
    const res = await exportByArea(params)
    if (res.code === 200 && res.data) {
      message.success('导出成功，请查看下载')
    }
  }

  const handleFilterChange = (key: string, value: unknown) => {
    if (key === 'area') setArea((value as string) || undefined)
    setPage(1)
  }

  const handleResetFilters = () => {
    setArea(undefined)
    setPointId(undefined)
    setDateRange(null)
    setPage(1)
  }

  const columns: DataTableColumn<MergedPressureRow>[] = [
    {
      title: '位点编号',
      dataIndex: 'point_id',
      key: 'point_id',
      width: 120,
      mono: true,
    },
    {
      title: '区域',
      dataIndex: 'area',
      key: 'area',
      width: 100,
    },
    {
      title: '日期',
      dataIndex: 'date',
      key: 'date',
      width: 120,
      mono: true,
    },
    {
      title: '标准压差 (Pa)',
      dataIndex: 'standard_pressure',
      key: 'standard_pressure',
      width: 120,
      align: 'center',
    },
    {
      title: '各时段压差值',
      key: 'values',
      render: (_: unknown, record: MergedPressureRow) => (
        <Space wrap>
          {Object.entries(record.time_slot_values).map(([slot, value]) => {
            const isDeviation =
              value !== null &&
              Math.abs((value || 0) - record.standard_pressure) > DEVIATION_THRESHOLD
            const meta = productionStatusMeta(
              PRESSURE_VALUE_STATE,
              isDeviation ? 'deviation' : 'normal',
            )
            return (
              <StatusBadge key={slot} tone={meta.tone}>
                {slot}: {value ?? '-'} Pa
              </StatusBadge>
            )
          })}
        </Space>
      ),
    },
    {
      title: '录入方式',
      dataIndex: 'input_type',
      key: 'input_type',
      width: 90,
      render: (type: string) => {
        const meta = productionStatusMeta(PRESSURE_INPUT_TYPE, type)
        return <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
      },
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 90,
      render: (status: string) => {
        const meta = productionStatusMeta(PRESSURE_AUDIT_STATUS, status)
        return <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
      },
    },
    {
      title: '操作',
      key: 'action',
      width: 80,
      fixed: 'right',
      render: (_: unknown, record: MergedPressureRow) => (
        <Popconfirm title="确认删除该记录？" onConfirm={() => handleDelete(record)}>
          <Button type="link" danger size="small" icon={<DeleteOutlined />} />
        </Popconfirm>
      ),
    },
  ]

  return (
    <PageContainer variant="list">
      <PageHeader title="数据记录" />

      <DataTable<MergedPressureRow>
        tableId="production-pressure-records"
        columns={columns}
        dataSource={records}
        rowKey={(r) => `${r.point_id}-${r.date}`}
        loading={loading}
        serverSide
        selectable
        rowSelection={{
          selectedRowKeys,
          onChange: (keys) => setSelectedRowKeys(keys),
        }}
        renderBatchActions={(rows) => (
          <Popconfirm
            title={`确认删除 ${rows.length} 条记录？`}
            onConfirm={() => handleBatchDelete(rows)}
          >
            <Button size="small" danger icon={<DeleteOutlined />}>
              批量删除 ({rows.length})
            </Button>
          </Popconfirm>
        )}
        search={{
          value: pointId ?? '',
          onChange: (value) => {
            setPointId(value || undefined)
            setPage(1)
          },
          placeholder: '位点编号',
        }}
        filters={[
          {
            key: 'area',
            label: '区域',
            type: 'select',
            options: AREA_OPTIONS.map((a) => ({ value: a, label: a })),
          },
        ]}
        filterValues={{ area }}
        onFilterChange={handleFilterChange}
        onResetFilters={handleResetFilters}
        extraFilters={
          <Space wrap>
            <RangePicker
              value={dateRange}
              onChange={(dates) => {
                setDateRange(dates as [dayjs.Dayjs, dayjs.Dayjs] | null)
                setPage(1)
              }}
            />
          </Space>
        }
        toolbarExtra={
          <Button icon={<ExportOutlined />} onClick={handleExport}>
            导出
          </Button>
        }
        onRefresh={() => invalidateKeys([queryKeys.pressureRecordsMerged()])}
        pagination={{
          current: page,
          pageSize,
          total,
          showQuickJumper: true,
          onChange: (p, ps) => {
            setPage(p)
            setPageSize(ps)
          },
        }}
      />
    </PageContainer>
  )
}