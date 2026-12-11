'use client'

import { useState } from 'react'
import { Button, Form, Input, Modal, Space } from 'antd'
import { DeleteOutlined, EditOutlined, EyeOutlined, PlusOutlined } from '@ant-design/icons'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { DataTable, PageContainer, PageHeader, StatusBadge, type DataTableColumn } from '@/components/ui'
import { useAppError } from '@/components/common/AppErrorProvider'
import { useUrlFilterState } from '@/hooks/useUrlFilterState'
import { formatError } from '@/lib/errors'
import {
  PROCESS_SPEC_STATUS,
  productionStatusMeta,
  statusFilterOptions,
} from '@/lib/production/status-map'
import { getProcessSpecs, createProcessSpec, updateProcessSpec, deleteProcessSpec } from '@/actions/production'
import type { ProcessSpec, ProcessSpecFormData, ProcessSpecStatus } from '@/types/production'

export function ProcessPageClient() {
  const { message, modal } = useAppError()
  const queryClient = useQueryClient()
  const [form] = Form.useForm()
  const [editForm] = Form.useForm()
  const [modalVisible, setModalVisible] = useState(false)
  const [editingSpec, setEditingSpec] = useState<ProcessSpec | null>(null)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  // 筛选条件回链 URL（S4）：product_code / status
  const [filters, setFilters, resetFilters] = useUrlFilterState<{ product_code: string | undefined; status: string | undefined }>({
    // 默认值用 undefined 而不是空串：空串会被 antd Select 当成「已选中的空值」，占位符不显示
    defaults: { product_code: undefined, status: undefined },
  })

  const searchText = filters.product_code || undefined
  const statusFilter = (filters.status || undefined) as ProcessSpecStatus | undefined

  const { data: specsData, isLoading: loading } = useQuery({
    queryKey: [
      'production-process-specs',
      { page, page_size: pageSize, status: statusFilter, product_code: searchText },
    ],
    queryFn: async () => {
      const response = await getProcessSpecs({
        page,
        page_size: pageSize,
        status: statusFilter,
        product_code: searchText,
      })
      if (response.code === 200) {
        return { data: response.data, total: response.meta?.total || 0 }
      }
      return { data: [], total: 0 }
    },
  })

  const processSpecs = specsData?.data || []
  const processSpecTotal = specsData?.total || 0

  const handleSearch = () => {
    setPage(1)
    queryClient.invalidateQueries({ queryKey: ['production-process-specs'] })
  }

  const handleFilterChange = (key: string, value: unknown) => {
    const next = ((value as string) ?? '') || undefined
    if (key === 'product_code') setFilters({ product_code: next })
    else if (key === 'status') setFilters({ status: next })
    setPage(1)
  }

  const handleResetFilters = () => {
    resetFilters()
    setPage(1)
  }

  const handleAdd = () => {
    setEditingSpec(null)
    form.resetFields()
    setModalVisible(true)
  }

  const handleEdit = (record: ProcessSpec) => {
    setEditingSpec(record)
    editForm.setFieldsValue(record)
    setModalVisible(true)
  }

  const handleDelete = async (id: string) => {
    modal.confirm({
      title: '确认删除',
      content: '确定要删除这个工艺规程吗？',
      onOk: async () => {
        try {
          const response = await deleteProcessSpec(id)
          if (response.code === 200) {
            message.success('删除成功')
            queryClient.invalidateQueries({ queryKey: ['production-process-specs'] })
          } else {
            message.error(formatError({ message: response.message }, '删除失败'))
          }
        } catch {
          message.error('删除失败')
        }
      },
    })
  }

  const handleSubmit = async () => {
    try {
      const values = editingSpec ? await editForm.validateFields() : await form.validateFields()

      if (editingSpec) {
        const response = await updateProcessSpec(editingSpec.id, values)
        if (response.code === 200) {
          message.success('更新成功')
          setModalVisible(false)
          queryClient.invalidateQueries({ queryKey: ['production-process-specs'] })
        } else {
          message.error(formatError({ message: response.message }, '更新失败'))
        }
      } else {
        const response = await createProcessSpec(values as ProcessSpecFormData)
        if (response.code === 200) {
          message.success('创建成功')
          setModalVisible(false)
          form.resetFields()
          queryClient.invalidateQueries({ queryKey: ['production-process-specs'] })
        } else {
          message.error(formatError({ message: response.message }, '创建失败'))
        }
      }
    } catch (error) {
      console.error('表单验证失败:', error)
    }
  }

  const columns: DataTableColumn<ProcessSpec>[] = [
    {
      title: '规程编号',
      dataIndex: 'spec_code',
      key: 'spec_code',
      width: 150,
      mono: true,
    },
    {
      title: '规程名称',
      dataIndex: 'spec_name',
      key: 'spec_name',
      width: 200,
    },
    {
      title: '产品编码',
      dataIndex: 'product_code',
      key: 'product_code',
      width: 120,
      mono: true,
    },
    {
      title: '产品名称',
      dataIndex: 'product_name',
      key: 'product_name',
      width: 150,
    },
    {
      title: '版本',
      dataIndex: 'version',
      key: 'version',
      width: 80,
      mono: true,
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 100,
      render: (status: ProcessSpecStatus) => {
        const meta = productionStatusMeta(PROCESS_SPEC_STATUS, status)
        return <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
      },
    },
    {
      title: '批准人',
      dataIndex: 'approved_by_name',
      key: 'approved_by_name',
      width: 100,
    },
    {
      title: '生效日期',
      dataIndex: 'effective_date',
      key: 'effective_date',
      width: 120,
      render: (date: string) => (date ? new Date(date).toLocaleDateString('zh-CN') : '-'),
    },
    {
      title: '创建时间',
      dataIndex: 'created_at',
      key: 'created_at',
      width: 160,
      render: (time: string) => (time ? new Date(time).toLocaleString('zh-CN') : '-'),
    },
    {
      title: '操作',
      key: 'action',
      width: 180,
      fixed: 'right',
      render: (_, record) => (
        <Space size="small">
          <Button type="link" size="small" icon={<EyeOutlined />}>
            查看
          </Button>
          <Button type="link" size="small" icon={<EditOutlined />} onClick={() => handleEdit(record)}>
            编辑
          </Button>
          <Button
            type="link"
            size="small"
            danger
            icon={<DeleteOutlined />}
            onClick={() => handleDelete(record.id)}
          >
            删除
          </Button>
        </Space>
      ),
    },
  ]

  return (
    <PageContainer variant="list">
      <PageHeader
        title="工艺规程"
        actions={
          <Button type="primary" icon={<PlusOutlined />} onClick={handleAdd}>
            新建规程
          </Button>
        }
      />

      <DataTable<ProcessSpec>
        tableId="production-process-specs"
        columns={columns}
        dataSource={processSpecs}
        rowKey="id"
        loading={loading}
        serverSide
        search={{
          value: filters.product_code ?? '',
          onChange: (value) => handleFilterChange('product_code', value),
          onSearch: handleSearch,
          placeholder: '搜索产品编码',
        }}
        filters={[
          {
            key: 'status',
            label: '状态',
            type: 'select',
            options: statusFilterOptions(PROCESS_SPEC_STATUS),
          },
        ]}
        filterValues={filters}
        onFilterChange={handleFilterChange}
        onResetFilters={handleResetFilters}
        pagination={{
          current: page,
          pageSize,
          total: processSpecTotal,
          showQuickJumper: true,
          onChange: (nextPage, nextPageSize) => {
            setPage(nextPage)
            setPageSize(nextPageSize)
          },
        }}
      />

      <Modal
        title={editingSpec ? '编辑工艺规程' : '新建工艺规程'}
        open={modalVisible}
        onOk={handleSubmit}
        onCancel={() => setModalVisible(false)}
        width={600}
        okText="确认"
        cancelText="取消"
      >
        <Form form={editingSpec ? editForm : form} layout="vertical" initialValues={editingSpec || undefined}>
          <div className="grid grid-cols-2 gap-4">
            <Form.Item
              name="spec_code"
              label="规程编号"
              rules={[{ required: true, message: '请输入规程编号' }]}
            >
              <Input placeholder="请输入规程编号" disabled={!!editingSpec} />
            </Form.Item>
            <Form.Item name="spec_name" label="规程名称">
              <Input placeholder="请输入规程名称" />
            </Form.Item>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Form.Item
              name="product_code"
              label="产品编码"
              rules={[{ required: true, message: '请输入产品编码' }]}
            >
              <Input placeholder="请输入产品编码" />
            </Form.Item>
            <Form.Item name="product_name" label="产品名称">
              <Input placeholder="请输入产品名称" />
            </Form.Item>
          </div>
          <Form.Item name="notes" label="备注">
            <Input.TextArea rows={3} placeholder="请输入备注" />
          </Form.Item>
        </Form>
      </Modal>
    </PageContainer>
  )
}