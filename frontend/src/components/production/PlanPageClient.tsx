'use client'

import { useState } from 'react'
import { Button, Form, Input, Modal, Select, Space } from 'antd'
import { DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { DataTable, PageContainer, PageHeader, StatusBadge, type DataTableColumn } from '@/components/ui'
import { useAppError } from '@/components/common/AppErrorProvider'
import { useUrlFilterState } from '@/hooks/useUrlFilterState'
import { formatError } from '@/lib/errors'
import { PLAN_STATUS, productionStatusMeta, statusFilterOptions } from '@/lib/production/status-map'
import { getPlans, createPlan, updatePlan, deletePlan } from '@/actions/production'
import type { ProductionPlan, ProductionPlanFormData, PlanStatus } from '@/types/production'

export function PlanPageClient() {
  const { message, modal } = useAppError()
  const queryClient = useQueryClient()
  const [form] = Form.useForm()
  const [editForm] = Form.useForm()
  const [modalVisible, setModalVisible] = useState(false)
  const [editingPlan, setEditingPlan] = useState<ProductionPlan | null>(null)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  // 筛选条件回链 URL（S4）：plan_month / status 可分享、可刷新恢复
  const [filters, setFilters, resetFilters] = useUrlFilterState<{ plan_month: string | undefined; status: string | undefined }>({
    // 默认值用 undefined 而不是空串：空串会被 antd Select 当成「已选中的空值」，占位符不显示
    defaults: { plan_month: undefined, status: undefined },
  })

  const searchMonth = filters.plan_month || undefined
  const statusFilter = (filters.status || undefined) as PlanStatus | undefined

  const { data: plansData, isLoading: loading } = useQuery({
    queryKey: ['production-plans', { page, page_size: pageSize, status: statusFilter, plan_month: searchMonth }],
    queryFn: async () => {
      const response = await getPlans({
        page,
        page_size: pageSize,
        status: statusFilter,
        plan_month: searchMonth,
      })
      if (response.code === 200) {
        return { data: response.data, total: response.meta?.total || 0 }
      }
      return { data: [], total: 0 }
    },
  })

  const plans = plansData?.data || []
  const planTotal = plansData?.total || 0

  const handleSearch = () => {
    setPage(1)
    queryClient.invalidateQueries({ queryKey: ['production-plans'] })
  }

  const handleFilterChange = (key: string, value: unknown) => {
    const next = ((value as string) ?? '') || undefined
    if (key === 'status') setFilters({ status: next })
    else if (key === 'plan_month') setFilters({ plan_month: next })
    setPage(1)
  }

  const handleResetFilters = () => {
    resetFilters()
    setPage(1)
  }

  const handleAdd = () => {
    setEditingPlan(null)
    form.resetFields()
    setModalVisible(true)
  }

  const handleEdit = (record: ProductionPlan) => {
    setEditingPlan(record)
    editForm.setFieldsValue(record)
    setModalVisible(true)
  }

  const handleDelete = async (id: string) => {
    modal.confirm({
      title: '确认删除',
      content: '确定要删除这个生产计划吗？',
      onOk: async () => {
        try {
          const response = await deletePlan(id)
          if (response.code === 200) {
            message.success('删除成功')
            queryClient.invalidateQueries({ queryKey: ['production-plans'] })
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
      const values = editingPlan ? await editForm.validateFields() : await form.validateFields()

      if (editingPlan) {
        const response = await updatePlan(editingPlan.id, values)
        if (response.code === 200) {
          message.success('更新成功')
          setModalVisible(false)
          queryClient.invalidateQueries({ queryKey: ['production-plans'] })
        } else {
          message.error(formatError({ message: response.message }, '更新失败'))
        }
      } else {
        const response = await createPlan(values as ProductionPlanFormData)
        if (response.code === 200) {
          message.success('创建成功')
          setModalVisible(false)
          form.resetFields()
          queryClient.invalidateQueries({ queryKey: ['production-plans'] })
        } else {
          message.error(formatError({ message: response.message }, '创建失败'))
        }
      }
    } catch (error) {
      console.error('表单验证失败:', error)
    }
  }

  const columns: DataTableColumn<ProductionPlan>[] = [
    {
      title: '计划编号',
      dataIndex: 'plan_no',
      key: 'plan_no',
      width: 150,
      mono: true,
    },
    {
      title: '计划名称',
      dataIndex: 'plan_name',
      key: 'plan_name',
      width: 200,
    },
    {
      title: '计划类型',
      dataIndex: 'plan_type',
      key: 'plan_type',
      width: 100,
    },
    {
      title: '计划月份',
      dataIndex: 'plan_month',
      key: 'plan_month',
      width: 120,
      mono: true,
    },
    {
      title: '总批次',
      dataIndex: 'total_batches',
      key: 'total_batches',
      width: 80,
      align: 'right',
    },
    {
      title: '已完成批次',
      dataIndex: 'completed_batches',
      key: 'completed_batches',
      width: 100,
      align: 'right',
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 100,
      render: (status: PlanStatus) => {
        const meta = productionStatusMeta(PLAN_STATUS, status)
        return <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
      },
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
      width: 150,
      fixed: 'right',
      render: (_, record) => (
        <Space size="small">
          <Button
            type="link"
            size="small"
            icon={<EditOutlined />}
            onClick={() => handleEdit(record)}
          >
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
        title="生产计划"
        actions={
          <Button type="primary" icon={<PlusOutlined />} onClick={handleAdd}>
            新建计划
          </Button>
        }
      />

      <DataTable<ProductionPlan>
        tableId="production-plans"
        columns={columns}
        dataSource={plans}
        rowKey="id"
        loading={loading}
        serverSide
        search={{
          value: filters.plan_month ?? '',
          onChange: (value) => handleFilterChange('plan_month', value),
          onSearch: handleSearch,
          placeholder: '搜索计划月份 (YYYY-MM)',
        }}
        filters={[
          {
            key: 'status',
            label: '状态',
            type: 'select',
            options: statusFilterOptions(PLAN_STATUS),
          },
        ]}
        filterValues={filters}
        onFilterChange={handleFilterChange}
        onResetFilters={handleResetFilters}
        pagination={{
          current: page,
          pageSize,
          total: planTotal,
          showQuickJumper: true,
          onChange: (nextPage, nextPageSize) => {
            setPage(nextPage)
            setPageSize(nextPageSize)
          },
        }}
      />

      <Modal
        title={editingPlan ? '编辑生产计划' : '新建生产计划'}
        open={modalVisible}
        onOk={handleSubmit}
        onCancel={() => setModalVisible(false)}
        width={600}
        okText="确认"
        cancelText="取消"
      >
        <Form form={editingPlan ? editForm : form} layout="vertical" initialValues={editingPlan || undefined}>
          <Form.Item
            name="plan_no"
            label="计划编号"
            rules={[{ required: true, message: '请输入计划编号' }]}
          >
            <Input placeholder="请输入计划编号" disabled={!!editingPlan} />
          </Form.Item>
          <div className="grid grid-cols-2 gap-4">
            <Form.Item name="plan_name" label="计划名称">
              <Input placeholder="请输入计划名称" />
            </Form.Item>
            <Form.Item name="plan_type" label="计划类型">
              <Select
                placeholder="请选择"
                options={[
                  { value: '月度计划', label: '月度计划' },
                  { value: '周计划', label: '周计划' },
                ]}
              />
            </Form.Item>
          </div>
          <Form.Item name="plan_month" label="计划月份">
            <Input placeholder="请输入计划月份 (YYYY-MM)" />
          </Form.Item>
          <Form.Item name="notes" label="备注">
            <Input.TextArea rows={3} placeholder="请输入备注" />
          </Form.Item>
        </Form>
      </Modal>
    </PageContainer>
  )
}