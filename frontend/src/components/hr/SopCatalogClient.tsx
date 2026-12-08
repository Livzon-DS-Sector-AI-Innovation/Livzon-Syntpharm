'use client'

import { useAppError } from '@/components/common/AppErrorProvider'
import { uploadSopCatalog } from '@/actions/hr'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button, Upload } from 'antd'
import { UploadOutlined } from '@ant-design/icons'
import { apiFetchPaginated, apiGet } from '@/lib/api/client'
import type { SopCatalogItem } from '@/types/hr'
import {
  DataTable,
  PageContainer,
  PageHeader,
  type DataTableColumn,
} from '@/components/ui'

export default function SopCatalogClient() {
  const { message } = useAppError()
  const [page, setPage] = useState(1)
  const [keyword, setKeyword] = useState('')
  const [dept, setDept] = useState<string | undefined>()
  const [cat, setCat] = useState<string | undefined>()

  const { data: deptsData } = useQuery({
    queryKey: ['hr-sop-departments'],
    queryFn: async () => {
      const data = await apiGet<string[]>('/api/v1/hr/sop-catalog/departments')
      return (data || []).map((d: string) => ({ value: d, label: d }))
    },
  })

  const departments = deptsData || []

  const { data: catsData } = useQuery({
    queryKey: ['hr-sop-categories', dept],
    queryFn: async () => {
      const url = dept
        ? `/api/v1/hr/sop-catalog/categories?department=${encodeURIComponent(dept)}`
        : '/api/v1/hr/sop-catalog/categories'
      const data = await apiGet<string[]>(url)
      return (data || []).map((c: string) => ({ value: c, label: c }))
    },
  })

  const categories = catsData || []

  const { data: catalogData, isLoading, refetch } = useQuery({
    queryKey: ['hr-sop-catalog', { page, keyword, dept, cat }],
    queryFn: async () => {
      const params = new URLSearchParams({ page: String(page), page_size: '50' })
      if (keyword) params.set('keyword', keyword)
      if (dept) params.set('department', dept)
      if (cat) params.set('category', cat)
      return apiFetchPaginated<SopCatalogItem>(`/api/v1/hr/sop-catalog?${params.toString()}`)
    },
  })

  const data = catalogData?.items || []
  const total = catalogData?.total || 0

  const columns: DataTableColumn<SopCatalogItem>[] = [
    { title: '文件名称', dataIndex: 'file_name', key: 'file_name', width: 350, fixed: 'left', ellipsis: true },
    { title: 'SOP 编号', dataIndex: 'sop_number', key: 'sop_number', width: 160, mono: true },
    {
      title: '培训类别',
      dataIndex: 'category',
      key: 'category',
      width: 200,
      columnFilter: {
        type: 'select',
        options: categories,
        value: cat,
        onChange: (v) => {
          setCat(v !== undefined ? String(v) : undefined)
          setPage(1)
        },
      },
    },
    {
      title: '所属部门',
      dataIndex: 'department',
      key: 'department',
      width: 180,
      columnFilter: {
        type: 'select',
        options: departments,
        value: dept,
        onChange: (v) => {
          setDept(v !== undefined ? String(v) : undefined)
          setCat(undefined)
          setPage(1)
        },
      },
    },
  ]

  return (
    <PageContainer variant="list">
      <PageHeader
        title="SOP 目录"
        actions={
          <Upload
            accept=".xlsx,.xls"
            showUploadList={false}
            customRequest={async ({ file }) => {
              try {
                const d = await uploadSopCatalog(file as File)
                message.success(`上传完成：新增${d.data.created}，更新${d.data.updated}`)
                setPage(1)
                void refetch()
              } catch {
                message.error('上传失败')
              }
            }}
          >
            <Button type="primary" icon={<UploadOutlined />}>
              上传 SOP 目录
            </Button>
          </Upload>
        }
      />

      <DataTable<SopCatalogItem>
        tableId="hr-sop-catalog"
        rowKey="id"
        columns={columns}
        dataSource={data}
        loading={isLoading}
        columnFilterMode="manual"
        scroll={{ x: 920 }}
        onRefresh={() => void refetch()}
        search={{
          value: keyword,
          onChange: (val) => {
            setKeyword(val)
            setPage(1)
          },
          placeholder: '搜索文件名称',
        }}
        onResetFilters={() => {
          setKeyword('')
          setDept(undefined)
          setCat(undefined)
          setPage(1)
        }}
        selectable
        pagination={{
          current: page,
          pageSize: 50,
          total,
          showSizeChanger: false,
          onChange: (p) => setPage(p),
        }}
      />
    </PageContainer>
  )
}
