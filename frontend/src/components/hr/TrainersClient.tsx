'use client'

import { useAppError } from '@/components/common/AppErrorProvider'
import { uploadTrainers } from '@/actions/hr'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button, Upload } from 'antd'
import { UploadOutlined } from '@ant-design/icons'
import { apiFetchPaginated, apiGet } from '@/lib/api/client'
import {
  DataTable,
  PageContainer,
  PageHeader,
  StatusBadge,
  type DataTableColumn,
} from '@/components/ui'

interface Trainer {
  id: string
  name: string
  department: string
  trainable_departments: string[]
  qualification_scope: string
  admin: string
  is_level1: boolean
}

export default function TrainersClient() {
  const { message } = useAppError()
  const [page, setPage] = useState(1)
  const [keyword, setKeyword] = useState('')
  const [dept, setDept] = useState<string | undefined>()

  const { data: deptsData } = useQuery({
    queryKey: ['hr-departments'],
    queryFn: async () => {
      const data = await apiGet<string[]>('/api/v1/hr/sop-catalog/departments')
      return (data || []).map((d: string) => ({ value: d, label: d }))
    },
  })

  const depts = deptsData || []

  const { data: trainersData, isLoading, refetch } = useQuery({
    queryKey: ['hr-trainers', { page, keyword, dept }],
    queryFn: async () => {
      const params = new URLSearchParams({ page: String(page), page_size: '50' })
      if (keyword) params.set('keyword', keyword)
      if (dept) params.set('department', dept)
      return apiFetchPaginated<Trainer>(`/api/v1/hr/trainers?${params.toString()}`)
    },
  })

  const data = trainersData?.items || []
  const total = trainersData?.total || 0

  const columns: DataTableColumn<Trainer>[] = [
    { title: '姓名', dataIndex: 'name', key: 'name', width: 110 },
    {
      title: '部门',
      dataIndex: 'department',
      key: 'department',
      width: 150,
      columnFilter: {
        type: 'select',
        options: depts,
        value: dept,
        onChange: (v) => {
          setDept(v !== undefined ? String(v) : undefined)
          setPage(1)
        },
      },
    },
    { title: '可培训部门', dataIndex: 'trainable_departments', key: 'trainable_departments', width: 160 },
    { title: '资格范围', dataIndex: 'qualification_scope', key: 'qualification_scope', width: 250, ellipsis: true },
    { title: '培训管理员', dataIndex: 'admin', key: 'admin', width: 110 },
    {
      title: '级别',
      dataIndex: 'is_level1',
      key: 'is_level1',
      width: 120,
      render: (v: boolean) =>
        v ? <StatusBadge tone="brand">一级培训师</StatusBadge> : <StatusBadge tone="neutral" hideDot>—</StatusBadge>,
    },
  ]

  return (
    <PageContainer variant="list">
      <PageHeader
        title="内训师台账"
        actions={
          <Upload
            accept=".xlsx,.xls"
            showUploadList={false}
            customRequest={async ({ file }) => {
              try {
                const d = await uploadTrainers(file as File)
                message.success(`上传完成：新增${d.data.created}，更新${d.data.updated}`)
                setPage(1)
                void refetch()
              } catch {
                message.error('上传失败')
              }
            }}
          >
            <Button type="primary" icon={<UploadOutlined />}>
              上传内训师
            </Button>
          </Upload>
        }
      />

      <DataTable<Trainer>
        tableId="hr-trainers"
        rowKey="id"
        columns={columns}
        dataSource={data}
        loading={isLoading}
        columnFilterMode="manual"
        onRefresh={() => void refetch()}
        search={{
          value: keyword,
          onChange: (val) => {
            setKeyword(val)
            setPage(1)
          },
          placeholder: '搜索姓名',
        }}
        onResetFilters={() => {
          setKeyword('')
          setDept(undefined)
          setPage(1)
        }}
        selectable
        pagination={{
          current: page,
          pageSize: 50,
          total,
          onChange: (p) => setPage(p),
        }}
      />
    </PageContainer>
  )
}
