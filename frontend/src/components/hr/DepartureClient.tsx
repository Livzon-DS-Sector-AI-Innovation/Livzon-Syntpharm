'use client'

import { useMemo, useState } from 'react'
import { Button } from 'antd'
import { EditOutlined, EyeOutlined } from '@ant-design/icons'
import { useQuery, useQueryClient } from '@tanstack/react-query'

import { fetchDepartureRecords } from '@/lib/api/client/hr'
import type { DepartureRecord } from '@/types/hr'
import DepartureRecordDetailDrawer from './DepartureRecordDetailDrawer'
import DepartureRecordFormDrawer from './DepartureRecordFormDrawer'
import LedgerTableShell from './LedgerTableShell'
import type { DataTableColumn } from '@/components/ui'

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

  const { data, isFetching, refetch } = useQuery({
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
      width: 140,
      render: (name: string, record: DepartureRecord) => (
        <button
          type="button"
          onClick={() => setDetailRecord(record)}
          className="cursor-pointer font-medium text-[var(--brand-primary)] hover:underline"
        >
          {name}
        </button>
      ),
    },
    {
      title: '一级部门',
      dataIndex: 'department_level1',
      key: 'department_level1',
      width: 170,
      columnFilter: {
        type: 'text',
        placeholder: '输入一级或二级部门名称',
        value: department || undefined,
        onChange: (v) => {
          setDepartment(v !== undefined ? String(v) : '')
          setPage(1)
        },
      },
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
      mono: true,
    },
    {
      title: '离职日期',
      dataIndex: 'leave_date',
      key: 'leave_date',
      width: 120,
      mono: true,
    },
    {
      title: '离职类别',
      dataIndex: 'leave_category',
      key: 'leave_category',
      width: 120,
    },
  ]

  return (
    <LedgerTableShell<DepartureRecord>
      tableId="hr-departure-ledger"
      title="离职管理"
      total={total}
      keywordPlaceholder="搜索姓名、部门、岗位"
      onKeywordChange={(value) => {
        setKeyword(value.trim())
        setPage(1)
      }}
      onResetFilters={() => {
        setDepartment('')
        setPage(1)
      }}
      onRefresh={() => void refetch()}
      columns={columns}
      records={records}
      loading={isFetching}
      page={page}
      pageSize={pageSize}
      onPageChange={(nextPage, nextPageSize) => {
        setPage(nextPage)
        setPageSize(nextPageSize)
      }}
      onCreate={openCreate}
      renderSingleActions={(record) => (
        <>
          <Button
            size="small"
            type="primary"
            icon={<EyeOutlined />}
            onClick={() => setDetailRecord(record)}
          >
            查看详情
          </Button>
          <Button
            size="small"
            icon={<EditOutlined />}
            onClick={() => openEdit(record)}
          >
            编辑
          </Button>
        </>
      )}
    >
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
    </LedgerTableShell>
  )
}
