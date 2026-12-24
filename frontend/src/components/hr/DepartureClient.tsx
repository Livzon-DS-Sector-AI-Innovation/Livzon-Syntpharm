'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { Button, Input } from 'antd'
import { EyeOutlined, PlusOutlined, SearchOutlined } from '@ant-design/icons'
import { useQuery, useQueryClient } from '@tanstack/react-query'

import {
  DataTable,
  FilterBar,
  PageContainer,
  PageHeader,
  StatusBadge,
  type DataTableColumn,
} from '@/components/ui'
import { fetchDepartureRecords } from '@/lib/api/client/hr'
import { DEPARTURE_SOURCE_STATUS, getStatusMeta } from '@/lib/hr/offboarding-status'
import type { DepartureRecord } from '@/types/hr'
import DepartureRecordDetailDrawer from './DepartureRecordDetailDrawer'
import DepartureRecordFormDrawer from './DepartureRecordFormDrawer'
import { OffboardingTabs } from './offboarding'

interface DepartureClientProps {
  initialRecords: DepartureRecord[]
  initialTotal: number
}

const QUERY_KEY = 'hr-departure-records'

export default function DepartureClient({ initialRecords, initialTotal }: DepartureClientProps) {
  const queryClient = useQueryClient()
  const [keyword, setKeyword] = useState('')
  const [department, setDepartment] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [detailRecord, setDetailRecord] = useState<DepartureRecord | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [editingRecord, setEditingRecord] = useState<DepartureRecord | null>(null)

  const initialData = useMemo<{ items: DepartureRecord[]; total: number } | undefined>(() => {
    if (keyword || department || page !== 1 || pageSize !== 20) return undefined
    return {
      items: initialRecords,
      total: initialTotal,
    }
  }, [keyword, department, page, pageSize, initialRecords, initialTotal])

  const { data, isFetching } = useQuery({
    queryKey: [QUERY_KEY, { keyword, department, page, pageSize }],
    queryFn: () =>
      fetchDepartureRecords({
        keyword: keyword || undefined,
        department: department || undefined,
        page,
        page_size: pageSize,
      }),
    initialData,
    staleTime: 0,
  })

  const records = data?.items ?? []
  const total = data?.total ?? 0

  const refresh = () => queryClient.invalidateQueries({ queryKey: [QUERY_KEY] })

  const openCreate = () => {
    setEditingRecord(null)
    setFormOpen(true)
  }

  const openEdit = (record: DepartureRecord) => {
    setEditingRecord(record)
    setFormOpen(true)
  }

  const columns: DataTableColumn<DepartureRecord>[] = [
    {
      title: '姓名',
      dataIndex: 'name',
      key: 'name',
      width: 150,
      render: (name: string) => <span className="font-medium">{name}</span>,
    },
    {
      title: '一级部门',
      dataIndex: 'department_level1',
      key: 'department_level1',
      width: 170,
    },
    {
      title: '二级部门',
      dataIndex: 'department_level2',
      key: 'department_level2',
      width: 150,
    },
    {
      title: '岗位',
      dataIndex: 'position',
      key: 'position',
      width: 140,
    },
    {
      title: '入职日期',
      dataIndex: 'hire_date',
      key: 'hire_date',
      width: 120,
    },
    {
      title: '离职日期',
      dataIndex: 'leave_date',
      key: 'leave_date',
      width: 120,
    },
    {
      title: '离职类别',
      dataIndex: 'leave_category',
      key: 'leave_category',
      width: 120,
    },
    {
      title: '来源',
      dataIndex: 'source',
      key: 'source',
      width: 120,
      render: (source: string | undefined, record: DepartureRecord) => {
        const meta = getStatusMeta(DEPARTURE_SOURCE_STATUS, source || 'manual')
        if (record.offboarding_flow_id) {
          return (
            <Link href={`/hr/offboarding/flows/${record.offboarding_flow_id}`}>
              <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
            </Link>
          )
        }
        return <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
      },
    },
    {
      title: '操作',
      key: 'action',
      width: 130,
      fixed: 'right',
      render: (_: unknown, record: DepartureRecord) => (
        <div className="flex gap-1">
          <Button type="link" size="small" icon={<EyeOutlined />} onClick={() => setDetailRecord(record)}>
            查看
          </Button>
          <Button type="link" size="small" onClick={() => openEdit(record)}>
            编辑
          </Button>
        </div>
      ),
    },
  ]

  return (
    <PageContainer variant="list">
      <PageHeader
        title="离职台账"
        subtitle="承接离职流程办结回流，并支持被动离职、退休返聘到期手工录入"
        breadcrumbs={[
          { label: '人事管理', href: '/hr' },
          { label: '离职管理', href: '/hr/offboarding' },
          { label: '离职台账' },
        ]}
      />
      <OffboardingTabs />

      <FilterBar
        search={{
          value: keyword,
          placeholder: '搜索姓名、部门、岗位',
          onChange: (value) => {
            setKeyword(value.trim())
            setPage(1)
          },
        }}
        extraFilters={
          <Input
            placeholder="一级或二级部门筛选"
            allowClear
            prefix={<SearchOutlined />}
            value={department}
            onChange={(event) => {
              setDepartment(event.target.value)
              setPage(1)
            }}
            className="w-56"
          />
        }
        onReset={() => {
          setKeyword('')
          setDepartment('')
          setPage(1)
        }}
      />

      <DataTable<DepartureRecord>
        rowKey="id"
        columns={columns}
        dataSource={records}
        loading={isFetching}
        scroll={{ x: 1270 }}
        toolbarExtra={
          <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
            新建
          </Button>
        }
        pagination={{
          current: page,
          pageSize,
          total,
          showSizeChanger: true,
          showTotal: (count) => `共 ${count} 条`,
          onChange: (nextPage, nextPageSize) => {
            setPage(nextPage)
            setPageSize(nextPageSize)
          },
        }}
      />

      <DepartureRecordDetailDrawer
        open={Boolean(detailRecord)}
        record={detailRecord}
        onClose={() => setDetailRecord(null)}
        onEdit={openEdit}
        onDeleted={refresh}
      />

      <DepartureRecordFormDrawer
        open={formOpen}
        record={editingRecord}
        onClose={() => setFormOpen(false)}
        onSaved={refresh}
      />
    </PageContainer>
  )
}
