'use client'

import { useMemo, useState } from 'react'
import { Button } from 'antd'
import { EditOutlined, EyeOutlined } from '@ant-design/icons'
import { useQuery, useQueryClient } from '@tanstack/react-query'

import { fetchOnboardingRecords } from '@/lib/api/client/hr'
import type { OnboardingRecord } from '@/types/hr'
import OnboardingRecordDetailDrawer from './OnboardingRecordDetailDrawer'
import OnboardingRecordFormDrawer from './OnboardingRecordFormDrawer'
import LedgerTableShell from './LedgerTableShell'
import type { DataTableColumn } from '@/components/ui'

interface OnboardingClientProps {
  initialRecords: OnboardingRecord[]
  initialTotal: number
}

const QUERY_KEY = 'hr-onboarding-records'

export default function OnboardingClient({ initialRecords, initialTotal }: OnboardingClientProps) {
  const queryClient = useQueryClient()
  const [keyword, setKeyword] = useState('')
  const [department, setDepartment] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [detailRecord, setDetailRecord] = useState<OnboardingRecord | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [editingRecord, setEditingRecord] = useState<OnboardingRecord | null>(null)

  const initialData = useMemo<{ items: OnboardingRecord[]; total: number } | undefined>(() => {
    if (keyword || department || page !== 1 || pageSize !== 20) return undefined
    return {
      items: initialRecords,
      total: initialTotal,
    }
  }, [keyword, department, page, pageSize, initialRecords, initialTotal])

  const { data, isFetching, refetch } = useQuery({
    queryKey: [QUERY_KEY, { keyword, department, page, pageSize }],
    queryFn: () =>
      fetchOnboardingRecords({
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

  const openEdit = (record: OnboardingRecord) => {
    setEditingRecord(record)
    setFormOpen(true)
  }

  const columns: DataTableColumn<OnboardingRecord>[] = [
    {
      title: '流水号',
      dataIndex: 'serial_no',
      key: 'serial_no',
      width: 112,
      mono: true,
    },
    {
      title: '姓名',
      dataIndex: 'name',
      key: 'name',
      width: 132,
      render: (name: string, record: OnboardingRecord) => (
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
      title: '入职类别',
      dataIndex: 'join_category',
      key: 'join_category',
      width: 130,
    },
  ]

  return (
    <LedgerTableShell<OnboardingRecord>
      tableId="hr-onboarding-ledger"
      title="入职台账"
      total={total}
      keywordPlaceholder="搜索流水号、姓名、部门、岗位"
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
      <OnboardingRecordDetailDrawer
        open={Boolean(detailRecord)}
        record={detailRecord}
        onClose={() => setDetailRecord(null)}
        onEdit={openEdit}
        onDeleted={refresh}
      />

      <OnboardingRecordFormDrawer
        open={formOpen}
        record={editingRecord}
        onClose={() => setFormOpen(false)}
        onSaved={refresh}
      />
    </LedgerTableShell>
  )
}
