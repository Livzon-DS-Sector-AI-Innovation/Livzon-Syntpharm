'use client'

import { useState } from 'react'
import {
  Button,
  Form,
  Input,
  InputNumber,
  Modal,
  Select,
  Space,
  Tooltip,
  theme,
} from 'antd'
import {
  CheckCircleOutlined,
  DeleteOutlined,
  DownloadOutlined,
  EditOutlined,
  PlayCircleOutlined,
  PlusOutlined,
  SearchOutlined,
} from '@ant-design/icons'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { DataTable, PageContainer, PageHeader, StatusBadge, type DataTableColumn } from '@/components/ui'
import { useAppError } from '@/components/common/AppErrorProvider'
import { useUrlFilterState } from '@/hooks/useUrlFilterState'
import { formatError } from '@/lib/errors'
import { BATCH_STATUS, productionStatusMeta, statusFilterOptions } from '@/lib/production/status-map'
import { getBatches, createBatch, updateBatch, updateBatchStatus, deleteBatch } from '@/actions/production'
import type { Batch, BatchFormData, BatchStatus } from '@/types/production'
import { BatchStatus as BatchStatusEnum } from '@/types/production'

// 导出批次数据为CSV
const exportBatchesToCsv = (batches: Batch[], labelOf: (status: BatchStatus) => string) => {
  const headers = ['批次号', '产品编码', '产品名称', '规格', '计划数量', '实际产出', '投入数量', '状态', '生产线', '开始时间', '结束时间']
  const rows = batches.map(b => [
    b.batch_no,
    b.product_code,
    b.product_name || '',
    b.specification || '',
    b.planned_qty || '',
    b.actual_qty || '',
    b.input_qty || '',
    labelOf(b.status),
    b.production_line || '',
    b.start_time ? new Date(b.start_time).toLocaleString('zh-CN') : '',
    b.end_time ? new Date(b.end_time).toLocaleString('zh-CN') : '',
  ])

  const csvContent = [headers, ...rows]
    .map(row => row.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(','))
    .join('\n')

  const BOM = '\uFEFF'
  const blob = new Blob([BOM + csvContent], { type: 'text/csv;charset=utf-8;' })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = `批次列表_${new Date().toISOString().slice(0, 10)}.csv`
  link.click()
  URL.revokeObjectURL(link.href)
}

export function BatchesPageClient() {
  const { message, modal } = useAppError()
  const { token } = theme.useToken()
  const queryClient = useQueryClient()
  const [form] = Form.useForm()
  const [editForm] = Form.useForm()
  const [modalVisible, setModalVisible] = useState(false)
  const [editingBatch, setEditingBatch] = useState<Batch | null>(null)
  const [productNameSearch, setProductNameSearch] = useState('')
  const [productionLineFilter, setProductionLineFilter] = useState<string | undefined>()
  const [exportLoading, setExportLoading] = useState(false)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  // 筛选条件回链 URL（S4）：batch_no / status
  const [filters, setFilters, resetFilters] = useUrlFilterState<{ batch_no: string | undefined; status: string | undefined }>({
    // 默认值用 undefined 而不是空串：空串会被 antd Select 当成「已选中的空值」，占位符不显示
    defaults: { batch_no: undefined, status: undefined },
  })

  const searchText = filters.batch_no ?? ''
  const statusFilter = (filters.status || undefined) as BatchStatus | undefined

  const { data: batchesData, isLoading: loading } = useQuery({
    queryKey: ['production-batches', { page, page_size: pageSize, status: statusFilter, batch_no: searchText || undefined }],
    queryFn: async () => {
      const response = await getBatches({
        page,
        page_size: pageSize,
        status: statusFilter,
        batch_no: searchText || undefined,
      })
      if (response.code === 200) {
        return { data: response.data, total: response.meta?.total || 0 }
      }
      return { data: [], total: 0 }
    },
  })

  const batches = batchesData?.data || []
  const batchTotal = batchesData?.total || 0

  const handleSearch = () => {
    setPage(1)
  }

  const handleFilterChange = (key: string, value: unknown) => {
    const next = ((value as string) ?? '') || undefined
    if (key === 'batch_no') setFilters({ batch_no: next })
    else if (key === 'status') setFilters({ status: next })
    setPage(1)
  }

  const handleResetFilters = () => {
    resetFilters()
    setPage(1)
  }

  const handleAdd = () => {
    setEditingBatch(null)
    form.resetFields()
    setModalVisible(true)
  }

  const handleEdit = (record: Batch) => {
    setEditingBatch(record)
    editForm.setFieldsValue(record)
    setModalVisible(true)
  }

  const handleDelete = async (id: string) => {
    modal.confirm({
      title: '确认删除',
      content: '确定要删除这个批次吗？',
      onOk: async () => {
        try {
          const response = await deleteBatch(id)
          if (response.code === 200) {
            message.success('删除成功')
            queryClient.invalidateQueries({ queryKey: ['production-batches'] })
          } else {
            message.error(formatError({ message: response.message }, '删除失败'))
          }
        } catch {
          message.error('删除失败')
        }
      },
    })
  }

  const handleStatusChange = async (id: string, newStatus: BatchStatus) => {
    try {
      const response = await updateBatchStatus(id, newStatus)
      if (response.code === 200) {
        message.success('状态更新成功')
        queryClient.invalidateQueries({ queryKey: ['production-batches'] })
      } else {
        message.error(formatError({ message: response.message }, '状态更新失败'))
      }
    } catch {
      message.error('状态更新失败')
    }
  }

  const handleSubmit = async () => {
    try {
      const values = editingBatch ? await editForm.validateFields() : await form.validateFields()

      if (editingBatch) {
        const response = await updateBatch(editingBatch.id, values as BatchFormData)
        if (response.code === 200) {
          message.success('更新成功')
          setModalVisible(false)
          queryClient.invalidateQueries({ queryKey: ['production-batches'] })
        } else {
          message.error(formatError({ message: response.message }, '更新失败'))
        }
      } else {
        const response = await createBatch(values as BatchFormData)
        if (response.code === 200) {
          message.success('创建成功')
          setModalVisible(false)
          form.resetFields()
          queryClient.invalidateQueries({ queryKey: ['production-batches'] })
        } else {
          message.error(formatError({ message: response.message }, '创建失败'))
        }
      }
    } catch (error) {
      console.error('表单验证失败:', error)
    }
  }

  const handleExport = async () => {
    setExportLoading(true)
    try {
      // 后端 /production/batches 的 page_size 上限是 200（Query(20, ge=1, le=200)），
      // 传 10000 会被 422 拒掉；导出需要按页拉全量。
      const exportPageSize = 200
      const all: Batch[] = []
      let exportPage = 1
      let total = Number.POSITIVE_INFINITY
      while (all.length < total) {
        // 导出必须与当前筛选一致，否则用户拿到的文件与界面不是同一份数据
        const response = await getBatches({
          page: exportPage,
          page_size: exportPageSize,
          status: statusFilter,
          batch_no: searchText || undefined,
        })
        if (response.code !== 200) {
          message.error(formatError({ message: response.message }, '导出失败'))
          return
        }
        const items = response.data || []
        all.push(...items)
        total = response.meta?.total ?? all.length
        if (items.length < exportPageSize) break
        exportPage += 1
      }
      exportBatchesToCsv(all, (status) => productionStatusMeta(BATCH_STATUS, status).label)
      message.success('导出成功')
    } catch {
      message.error('导出失败')
    } finally {
      setExportLoading(false)
    }
  }

  const columns: DataTableColumn<Batch>[] = [
    {
      title: '批次号',
      dataIndex: 'batch_no',
      key: 'batch_no',
      width: 150,
      fixed: 'left',
      mono: true,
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
      title: '规格',
      dataIndex: 'specification',
      key: 'specification',
      width: 100,
    },
    {
      title: '计划数量',
      dataIndex: 'planned_qty',
      key: 'planned_qty',
      width: 100,
      align: 'right',
      render: (qty: number) => qty?.toFixed(2) || '-',
    },
    {
      title: '实际产出',
      dataIndex: 'actual_qty',
      key: 'actual_qty',
      width: 100,
      align: 'right',
      render: (qty: number) => qty?.toFixed(2) || '-',
    },
    {
      title: '投入数量',
      dataIndex: 'input_qty',
      key: 'input_qty',
      width: 100,
      align: 'right',
      render: (qty: number) => qty?.toFixed(2) || '-',
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 100,
      render: (status: BatchStatus) => {
        const meta = productionStatusMeta(BATCH_STATUS, status)
        return <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
      },
    },
    {
      title: '生产线',
      dataIndex: 'production_line',
      key: 'production_line',
      width: 100,
    },
    {
      title: '开始时间',
      dataIndex: 'start_time',
      key: 'start_time',
      width: 160,
      render: (time: string) => time ? new Date(time).toLocaleString('zh-CN') : '-',
    },
    {
      title: '结束时间',
      dataIndex: 'end_time',
      key: 'end_time',
      width: 160,
      render: (time: string) => time ? new Date(time).toLocaleString('zh-CN') : '-',
    },
    {
      title: '操作',
      key: 'action',
      width: 200,
      fixed: 'right',
      render: (_, record) => (
        <Space size="small">
          {record.status === BatchStatusEnum.DRAFT && (
            <Tooltip title="下达">
              <Button
                type="link"
                size="small"
                icon={<PlayCircleOutlined />}
                onClick={() => handleStatusChange(record.id, BatchStatusEnum.RELEASED)}
              />
            </Tooltip>
          )}
          {record.status === BatchStatusEnum.RELEASED && (
            <Tooltip title="开始执行">
              <Button
                type="link"
                size="small"
                icon={<PlayCircleOutlined />}
                style={{ color: token.colorSuccess }}
                onClick={() => handleStatusChange(record.id, BatchStatusEnum.IN_PROGRESS)}
              />
            </Tooltip>
          )}
          {record.status === BatchStatusEnum.IN_PROGRESS && (
            <Tooltip title="完成">
              <Button
                type="link"
                size="small"
                icon={<CheckCircleOutlined />}
                style={{ color: token.colorSuccess }}
                onClick={() => handleStatusChange(record.id, BatchStatusEnum.COMPLETED)}
              />
            </Tooltip>
          )}
          <Button
            type="link"
            size="small"
            icon={<EditOutlined />}
            onClick={() => handleEdit(record)}
            disabled={record.status !== BatchStatusEnum.DRAFT}
          >
            编辑
          </Button>
          <Button
            type="link"
            size="small"
            danger
            icon={<DeleteOutlined />}
            onClick={() => handleDelete(record.id)}
            disabled={record.status !== BatchStatusEnum.DRAFT}
          >
            删除
          </Button>
        </Space>
      ),
    },
  ]

  return (
    <PageContainer variant="list">
      <PageHeader title="批次管理" />

      <DataTable<Batch>
        tableId="production-batches"
        columns={columns}
        dataSource={batches}
        rowKey="id"
        loading={loading}
        serverSide
        toolbarExtra={
          <Space>
            <Button icon={<DownloadOutlined />} onClick={handleExport} loading={exportLoading}>
              导出
            </Button>
            <Button type="primary" icon={<PlusOutlined />} onClick={handleAdd}>
              新建批次
            </Button>
          </Space>
        }
        search={{
          value: filters.batch_no ?? '',
          onChange: (value) => handleFilterChange('batch_no', value),
          onSearch: handleSearch,
          placeholder: '批次号',
        }}
        filters={[
          {
            key: 'status',
            label: '状态',
            type: 'select',
            options: statusFilterOptions(BATCH_STATUS),
          },
        ]}
        filterValues={filters}
        onFilterChange={handleFilterChange}
        onResetFilters={handleResetFilters}
        extraFilters={
          <Space>
            {/* 说明：产品名称 / 生产线两个筛选目前只做前端状态记录，未进入查询参数（与迁移前行为一致） */}
            <Input
              placeholder="产品名称"
              prefix={<SearchOutlined />}
              value={productNameSearch}
              onChange={(e) => setProductNameSearch(e.target.value)}
              onPressEnter={handleSearch}
              style={{ width: 180 }}
              allowClear
            />
            <Select
              placeholder="生产线"
              allowClear
              value={productionLineFilter}
              onChange={(value) => {
                setProductionLineFilter(value)
                setPage(1)
              }}
              style={{ width: 148 }}
              options={[
                { value: 'A线', label: 'A线' },
                { value: 'B线', label: 'B线' },
                { value: 'C线', label: 'C线' },
              ]}
            />
          </Space>
        }
        pagination={{
          current: page,
          pageSize,
          total: batchTotal,
          showQuickJumper: true,
          onChange: (nextPage, nextPageSize) => {
            setPage(nextPage)
            setPageSize(nextPageSize)
          },
        }}
      />

      <Modal
        title={editingBatch ? '编辑批次' : '新建批次'}
        open={modalVisible}
        onOk={handleSubmit}
        onCancel={() => setModalVisible(false)}
        width={600}
        okText="确认"
        cancelText="取消"
      >
        <Form
          form={editingBatch ? editForm : form}
          layout="vertical"
          initialValues={editingBatch || undefined}
        >
          <Form.Item
            name="batch_no"
            label="批次号"
            rules={[{ required: true, message: '请输入批次号' }]}
          >
            <Input placeholder="请输入批次号" disabled={!!editingBatch} />
          </Form.Item>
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
          <div className="grid grid-cols-2 gap-4">
            <Form.Item name="specification" label="规格">
              <Input placeholder="请输入规格" />
            </Form.Item>
            <Form.Item name="unit" label="单位">
              <Input placeholder="请输入单位" />
            </Form.Item>
          </div>
          <div className="grid grid-cols-3 gap-4">
            <Form.Item name="planned_qty" label="计划数量">
              <InputNumber min={0} className="w-full" placeholder="请输入计划数量" />
            </Form.Item>
            <Form.Item name="input_qty" label="投入数量">
              <InputNumber min={0} className="w-full" placeholder="请输入投入数量" />
            </Form.Item>
            <Form.Item name="actual_qty" label="实际产出">
              <InputNumber min={0} className="w-full" placeholder="请输入实际产出" />
            </Form.Item>
          </div>
          <Form.Item name="production_line" label="生产线">
            <Select placeholder="请选择生产线" allowClear>
              <Select.Option value="A线">A线</Select.Option>
              <Select.Option value="B线">B线</Select.Option>
              <Select.Option value="C线">C线</Select.Option>
            </Select>
          </Form.Item>
          <Form.Item name="notes" label="备注">
            <Input.TextArea rows={3} placeholder="请输入备注" />
          </Form.Item>
        </Form>
      </Modal>
    </PageContainer>
  )
}