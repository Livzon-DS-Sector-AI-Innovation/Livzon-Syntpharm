'use client'
import { formatError } from '@/lib/errors'

import { useAppError } from '@/components/common/AppErrorProvider'
import {
  useState } from 'react'
import {
  Button,
  Input,
  Select,
  Modal,
  Form,
  Tag,
  Row,
  Col,
} from 'antd'
import {
  DataTable,
  PageContainer,
  PageHeader,
  type DataTableColumn,
} from '@/components/ui'
import {
  PlusOutlined,
  EditOutlined,
  DeleteOutlined,
} from '@ant-design/icons'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { getPlans, createPlan, updatePlan, deletePlan } from '@/actions/production'
import type { ProductionPlan, ProductionPlanFormData, PlanStatus } from '@/types/production'
import { PLAN_STATUS_OPTIONS } from '@/types/production'

const getStatusColor = (status: PlanStatus) => {
  const option = PLAN_STATUS_OPTIONS.find((o) => o.value === status)
  return option?.color || 'default'
}

const getStatusLabel = (status: PlanStatus) => {
  const option = PLAN_STATUS_OPTIONS.find((o) => o.value === status)
  return option?.label || status
}

export function PlanPageClient() {
  const { message, modal } = useAppError()
  const queryClient = useQueryClient()
  const [form] = Form.useForm()
  const [editForm] = Form.useForm()
  const [modalVisible, setModalVisible] = useState(false)
  const [editingPlan, setEditingPlan] = useState<ProductionPlan | null>(null)
  const [searchMonth, setSearchMonth] = useState<string | undefined>()
  const [statusFilter, setStatusFilter] = useState<PlanStatus | undefined>()
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)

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
    },
    {
      title: '总批次',
      dataIndex: 'total_batches',
      key: 'total_batches',
      width: 80,
    },
    {
      title: '已完成批次',
      dataIndex: 'completed_batches',
      key: 'completed_batches',
      width: 100,
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 100,
      filterLabel: (v) => getStatusLabel(v as PlanStatus),
      columnFilter: {
        type: 'select',
        options: [
          { value: 'draft', label: '草稿' },
          { value: 'approved', label: '已批准' },
          { value: 'executing', label: '执行中' },
          { value: 'completed', label: '已完成' },
        ],
        value: statusFilter,
        onChange: (v) => {
          setStatusFilter(v !== undefined ? (String(v) as PlanStatus) : undefined)
          setPage(1)
        },
      },
      render: (status: PlanStatus) => (
        <Tag color={getStatusColor(status)}>{getStatusLabel(status)}</Tag>
      ),
    },
    {
      title: '创建时间',
      dataIndex: 'created_at',
      key: 'created_at',
      width: 160,
      render: (time: string) => time ? new Date(time).toLocaleString('zh-CN') : '-',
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
        columnFilterMode="manual"
        scroll={{ x: 1000 }}
        onRefresh={handleSearch}
        selectable
        renderSingleActions={(record) => (
          <>
            <Button
              size="small"
              type="primary"
              icon={<EditOutlined />}
              onClick={() => handleEdit(record)}
            >
              编辑
            </Button>
            <Button
              size="small"
              danger
              icon={<DeleteOutlined />}
              onClick={() => handleDelete(record.id)}
            >
              删除
            </Button>
          </>
        )}
        search={{
          value: searchMonth ?? '',
          onChange: (val) => setSearchMonth(val || undefined),
          onSearch: handleSearch,
          placeholder: '搜索计划月份 (YYYY-MM)',
        }}
        onResetFilters={() => {
          setSearchMonth(undefined)
          setStatusFilter(undefined)
          setPage(1)
        }}
        pagination={{
          current: page,
          pageSize: pageSize,
          total: planTotal,
          showQuickJumper: true,
          onChange: (p, ps) => {
            setPage(p)
            setPageSize(ps)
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
          <Row gutter={16}>
            <Col span={12}>
              <Form.Item name="plan_name" label="计划名称">
                <Input placeholder="请输入计划名称" />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="plan_type" label="计划类型">
                <Select
                  placeholder="请选择"
                  options={[
                    { value: '月度计划', label: '月度计划' },
                    { value: '周计划', label: '周计划' },
                  ]}
                />
              </Form.Item>
            </Col>
          </Row>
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
