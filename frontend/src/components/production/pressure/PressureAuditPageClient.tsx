'use client'

import { useState } from 'react'
import {
  Button,
  DatePicker,
  Input,
  Modal,
  Popconfirm,
  Select,
  Space,
  theme,
} from 'antd'
import { CheckOutlined, CloseOutlined } from '@ant-design/icons'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  DataTable,
  PageContainer,
  PageHeader,
  StatCard,
  StatRow,
  StatusBadge,
  type DataTableColumn,
} from '@/components/ui'
import { useAppError } from '@/components/common/AppErrorProvider'
import {
  getPressureRecords,
  auditPressureRecord,
  batchAuditPressureRecords,
  getAuditStats,
} from '@/actions/pressure'
import { AREA_OPTIONS } from '@/types/pressure'
import type { PressureRecord } from '@/types/pressure'
import {
  PRESSURE_AUDIT_STATUS,
  PRESSURE_INPUT_TYPE,
  productionStatusMeta,
  statusFilterOptions,
} from '@/lib/production/status-map'
import dayjs from 'dayjs'

const { RangePicker } = DatePicker

const EMPTY_STATS = { pending_count: 0, today_approved_count: 0, rejected_count: 0 }

export function PressureAuditPageClient() {
  const { message } = useAppError()
  const { token } = theme.useToken()
  const queryClient = useQueryClient()
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [area, setArea] = useState<string>()
  const [status, setStatus] = useState<string>('pending')
  const [dateRange, setDateRange] = useState<[dayjs.Dayjs, dayjs.Dayjs] | null>(null)
  const [selectedRowKeys, setSelectedRowKeys] = useState<React.Key[]>([])
  const [rejectModalOpen, setRejectModalOpen] = useState(false)
  const [rejectTarget, setRejectTarget] = useState<string | null>(null)
  const [rejectReason, setRejectReason] = useState('')

  const { data: recordsData, isLoading: loading } = useQuery({
    queryKey: ['pressure-audit-records', { page, page_size: pageSize, status, area, dateRange: dateRange ? [dateRange[0].toISOString(), dateRange[1].toISOString()] : null }],
    queryFn: async () => {
      const params: NonNullable<Parameters<typeof getPressureRecords>[0]> = { page, page_size: pageSize, status }
      if (area) params.area = area
      if (dateRange) {
        params.start_date = dateRange[0].startOf('day').toISOString()
        params.end_date = dateRange[1].endOf('day').toISOString()
      }
      const recordsRes = await getPressureRecords(params)
      if (recordsRes.code === 200) {
        return { data: recordsRes.data || [], total: recordsRes.meta?.total || 0 }
      }
      return { data: [], total: 0 }
    },
  })

  const { data: auditStats = EMPTY_STATS } = useQuery({
    queryKey: ['pressure-audit-stats'],
    queryFn: async () => {
      const statsRes = await getAuditStats()
      if (statsRes.code === 200) {
        return statsRes.data
      }
      return EMPTY_STATS
    },
  })

  const records = recordsData?.data || []
  const total = recordsData?.total || 0

  const refreshList = () => {
    queryClient.invalidateQueries({ queryKey: ['pressure-audit-records'] })
    queryClient.invalidateQueries({ queryKey: ['pressure-audit-stats'] })
  }

  const handleApprove = async (id: string) => {
    const res = await auditPressureRecord(id, { status: 'approved' })
    if (res.code === 200) {
      message.success('审核通过')
      refreshList()
    }
  }

  const handleReject = async () => {
    if (!rejectTarget || !rejectReason.trim()) {
      message.warning('请填写驳回原因')
      return
    }
    const res = await auditPressureRecord(rejectTarget, {
      status: 'rejected',
      reject_reason: rejectReason,
    })
    if (res.code === 200) {
      message.success('已驳回')
      setRejectModalOpen(false)
      setRejectTarget(null)
      setRejectReason('')
      refreshList()
    }
  }

  const handleBatchApprove = async () => {
    const res = await batchAuditPressureRecords({
      ids: selectedRowKeys as string[],
      status: 'approved',
    })
    if (res.code === 200) {
      message.success(`批量通过 ${res.data?.success_count || 0} 条`)
      setSelectedRowKeys([])
      refreshList()
    }
  }

  const handleFilterChange = (key: string, value: unknown) => {
    if (key === 'status') setStatus((value as string) || 'pending')
    setPage(1)
  }

  const handleResetFilters = () => {
    setArea(undefined)
    setStatus('pending')
    setDateRange(null)
    setPage(1)
  }

  const columns: DataTableColumn<PressureRecord>[] = [
    {
      title: '位点编号',
      dataIndex: 'point_id',
      key: 'point_id',
      width: 120,
      mono: true,
    },
    { title: '区域', dataIndex: 'area', key: 'area', width: 100 },
    { title: '压差值 (Pa)', dataIndex: 'pressure_value', key: 'pressure_value', width: 110, align: 'center' },
    { title: '标准压差', dataIndex: 'standard_pressure', key: 'standard_pressure', width: 100, align: 'center' },
    {
      title: '记录时间',
      dataIndex: 'record_time',
      key: 'record_time',
      width: 170,
      mono: true,
      render: (t: string) => new Date(t).toLocaleString('zh-CN'),
    },
    { title: '时段', dataIndex: 'time_slot', key: 'time_slot', width: 80 },
    {
      title: '录入方式',
      dataIndex: 'input_type',
      key: 'input_type',
      width: 90,
      render: (t: string) => {
        const meta = productionStatusMeta(PRESSURE_INPUT_TYPE, t)
        return <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
      },
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 90,
      render: (s: string) => {
        const meta = productionStatusMeta(PRESSURE_AUDIT_STATUS, s)
        return <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
      },
    },
    {
      title: '操作',
      key: 'action',
      width: 120,
      fixed: 'right',
      render: (_: unknown, record: PressureRecord) =>
        record.status === 'pending' ? (
          <Space size="small">
            <Button
              type="link"
              size="small"
              icon={<CheckOutlined />}
              style={{ color: token.colorSuccess }}
              onClick={() => handleApprove(record.id)}
            />
            <Button
              type="link"
              size="small"
              danger
              icon={<CloseOutlined />}
              onClick={() => {
                setRejectTarget(record.id)
                setRejectModalOpen(true)
              }}
            />
          </Space>
        ) : null,
    },
  ]

  return (
    <PageContainer variant="list">
      <PageHeader title="审核管理" />

      <StatRow columns={3}>
        <StatCard label="待审核" value={auditStats.pending_count} tone="warning" />
        <StatCard label="今日已通过" value={auditStats.today_approved_count} tone="success" />
        <StatCard label="已驳回" value={auditStats.rejected_count} tone="error" />
      </StatRow>

      <DataTable<PressureRecord>
        tableId="production-pressure-audit"
        columns={columns}
        dataSource={records}
        rowKey="id"
        loading={loading}
        serverSide
        keepSelectedAcrossPages
        selectable
        rowSelection={{
          selectedRowKeys,
          onChange: (keys) => setSelectedRowKeys(keys),
          getCheckboxProps: (record) => ({ disabled: record.status !== 'pending' }),
        }}
        renderBatchActions={() => (
          <Popconfirm
            title={`确认通过 ${selectedRowKeys.length} 条记录？`}
            onConfirm={handleBatchApprove}
          >
            <Button size="small" type="primary" icon={<CheckOutlined />}>
              批量通过 ({selectedRowKeys.length})
            </Button>
          </Popconfirm>
        )}
        filters={[
          {
            key: 'status',
            label: '审核状态',
            type: 'select',
            options: statusFilterOptions(PRESSURE_AUDIT_STATUS),
          },
        ]}
        filterValues={{ status }}
        onFilterChange={handleFilterChange}
        onResetFilters={handleResetFilters}
        extraFilters={
          <Space wrap>
            <Select
              placeholder="区域"
              allowClear
              value={area}
              style={{ width: 140 }}
              options={AREA_OPTIONS.map((a) => ({ value: a, label: a }))}
              onChange={(v) => {
                setArea(v)
                setPage(1)
              }}
            />
            <RangePicker
              value={dateRange}
              onChange={(dates) => {
                setDateRange(dates as [dayjs.Dayjs, dayjs.Dayjs] | null)
                setPage(1)
              }}
            />
          </Space>
        }
        onRefresh={() => queryClient.invalidateQueries({ queryKey: ['pressure-audit-records'] })}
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

      <Modal
        title="驳回记录"
        open={rejectModalOpen}
        onOk={handleReject}
        onCancel={() => {
          setRejectModalOpen(false)
          setRejectTarget(null)
          setRejectReason('')
        }}
      >
        <Input.TextArea
          rows={3}
          placeholder="请填写驳回原因"
          value={rejectReason}
          onChange={(e) => setRejectReason(e.target.value)}
        />
      </Modal>
    </PageContainer>
  )
}