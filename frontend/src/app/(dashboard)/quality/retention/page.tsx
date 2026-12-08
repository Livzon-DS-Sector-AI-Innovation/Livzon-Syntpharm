'use client'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Tag } from 'antd'
import dayjs from 'dayjs'
import {
  SampleRetentionLedger,
  RetentionStatus,
  RetentionStatusLabels,
  RetentionStatusColors,
  RetentionLedgerFilter,
  RetentionLedgerListResponse,
} from '@/types/sampling'
import { getRetentionLedger } from '@/actions/quality'
import {
  DataTable,
  PageContainer,
  PageHeader,
  type DataTableColumn,
} from '@/components/ui'

const initialFilters: RetentionLedgerFilter = {
  order_no: '',
  sample_no: '',
  material_code: '',
  material_name: '',
  retention_status: undefined,
}

export default function RetentionLedgerPage() {
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [filters, setFilters] = useState<RetentionLedgerFilter>(initialFilters)

  const { data: queryResult, isLoading: loading, refetch } = useQuery({
    queryKey: ['retention-ledger', filters, page, pageSize],
    queryFn: async () => {
      const response = await getRetentionLedger({
        ...filters,
        page,
        page_size: pageSize,
      })
      if (response.code === 200 || response.code === 0) {
        return response.data as RetentionLedgerListResponse
      }
      return null
    },
  })

  const data = queryResult?.items || []
  const total = queryResult?.total || 0

  const handleReset = () => {
    setFilters(initialFilters)
    setPage(1)
  }

  const columns: DataTableColumn<SampleRetentionLedger>[] = [
    {
      title: '取样单号',
      dataIndex: 'order_no',
      key: 'order_no',
      width: 150,
      mono: true,
      columnFilter: {
        type: 'text',
        placeholder: '输入取样单号',
        value: filters.order_no || undefined,
        onChange: (v) => {
          setFilters((prev) => ({ ...prev, order_no: v !== undefined ? String(v) : undefined }))
          setPage(1)
        },
      },
    },
    {
      title: '样品编号',
      dataIndex: 'sample_no',
      key: 'sample_no',
      width: 150,
      mono: true,
      columnFilter: {
        type: 'text',
        placeholder: '输入样品编号',
        value: filters.sample_no || undefined,
        onChange: (v) => {
          setFilters((prev) => ({ ...prev, sample_no: v !== undefined ? String(v) : undefined }))
          setPage(1)
        },
      },
    },
    {
      title: '物料编码',
      dataIndex: 'material_code',
      key: 'material_code',
      width: 120,
      mono: true,
      columnFilter: {
        type: 'text',
        placeholder: '输入物料编码',
        value: filters.material_code || undefined,
        onChange: (v) => {
          setFilters((prev) => ({ ...prev, material_code: v !== undefined ? String(v) : undefined }))
          setPage(1)
        },
      },
    },
    { title: '物料名称', dataIndex: 'material_name', key: 'material_name', width: 180, ellipsis: true },
    { title: '批次号', dataIndex: 'batch_no', key: 'batch_no', width: 120, mono: true },
    { title: '留样份数', dataIndex: 'retention_count', key: 'retention_count', width: 90, align: 'right', mono: true },
    { title: '存放位置', dataIndex: 'retention_location', key: 'retention_location', width: 150, ellipsis: true },
    {
      title: '留样日期',
      dataIndex: 'retention_date',
      key: 'retention_date',
      width: 120,
      mono: true,
      render: (value) => (value ? dayjs(value).format('YYYY-MM-DD') : '—'),
    },
    {
      title: '有效期',
      dataIndex: 'expiry_date',
      key: 'expiry_date',
      width: 120,
      mono: true,
      render: (value) => (value ? dayjs(value).format('YYYY-MM-DD') : '—'),
    },
    {
      title: '状态',
      dataIndex: 'retention_status',
      key: 'retention_status',
      width: 100,
      filterLabel: (v) => RetentionStatusLabels[v as RetentionStatus] ?? v,
      columnFilter: {
        type: 'select',
        options: Object.entries(RetentionStatusLabels).map(([value, label]) => ({ value, label })),
        value: filters.retention_status,
        onChange: (v) => {
          setFilters((prev) => ({
            ...prev,
            retention_status: v !== undefined ? (String(v) as RetentionStatus) : undefined,
          }))
          setPage(1)
        },
      },
      render: (value: RetentionStatus) => (
        <Tag color={RetentionStatusColors[value]}>
          {RetentionStatusLabels[value]}
        </Tag>
      ),
    },
    {
      title: '处置日期',
      dataIndex: 'disposal_date',
      key: 'disposal_date',
      width: 120,
      mono: true,
      render: (value) => (value ? dayjs(value).format('YYYY-MM-DD') : '—'),
    },
    { title: '处置方式', dataIndex: 'disposal_method', key: 'disposal_method', width: 100 },
    {
      title: '创建时间',
      dataIndex: 'created_at',
      key: 'created_at',
      width: 160,
      mono: true,
      render: (value) => (value ? dayjs(value).format('YYYY-MM-DD HH:mm') : '—'),
    },
  ]

  return (
    <PageContainer variant="list">
      <PageHeader title="留样管理" />

      <DataTable<SampleRetentionLedger>
        tableId="quality-retention-ledger"
        columns={columns}
        dataSource={data}
        rowKey="id"
        loading={loading}
        columnFilterMode="manual"
        scroll={{ x: 1540 }}
        onRefresh={() => void refetch()}
        selectable
        search={{
          value: filters.material_name ?? '',
          onChange: (val) => {
            setFilters((prev) => ({ ...prev, material_name: val || undefined }))
            setPage(1)
          },
          placeholder: '搜索物料名称',
        }}
        onResetFilters={handleReset}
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
