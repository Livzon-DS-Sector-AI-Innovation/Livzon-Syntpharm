'use client'

import { useState } from 'react'
import {
  Button,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Select,
  Space,
} from 'antd'
import { DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  DataTable,
  PageContainer,
  PageHeader,
  type DataTableColumn,
} from '@/components/ui'
import { useAppError } from '@/components/common/AppErrorProvider'
import {
  getPointMappings,
  createPointMapping,
  updatePointMapping,
  deletePointMapping,
  checkPointIdUnique,
} from '@/actions/pressure'
import { AREA_OPTIONS } from '@/types/pressure'
import type { PointMapping } from '@/types/pressure'
import { formatError } from '@/lib/errors'

export function PressurePointManagementPageClient() {
  const { message } = useAppError()
  const queryClient = useQueryClient()
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [area, setArea] = useState<string>()
  const [keyword, setKeyword] = useState<string>()
  // 搜索框的即时输入值：只有回车/点击搜索才提交为查询条件（与迁移前 Input.Search 一致）
  const [keywordInput, setKeywordInput] = useState('')
  const [modalOpen, setModalOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form] = Form.useForm()

  const { data: mappingsData, isLoading: loading } = useQuery({
    queryKey: ['pressure-point-mappings', { area, keyword, page, page_size: pageSize }],
    queryFn: async () => {
      const res = await getPointMappings({ area, keyword, page, page_size: pageSize })
      if (res.code === 200) {
        return { data: res.data || [], total: res.meta?.total || 0 }
      }
      return { data: [], total: 0 }
    },
  })

  const mappings = mappingsData?.data || []
  const total = mappingsData?.total || 0

  const handleSubmit = async () => {
    try {
      const values = await form.validateFields()
      let saved = false
      if (editingId) {
        const res = await updatePointMapping(editingId, {
          area: values.area,
          standard_pressure: values.standard_pressure,
        })
        if (res.code === 200) {
          message.success('更新成功')
          saved = true
        } else {
          message.error(formatError({ message: res.message }, '更新失败'))
        }
      } else {
        const check = await checkPointIdUnique(values.point_id)
        if (check.data?.exists) {
          message.error(`位点编号 ${values.point_id} 已存在`)
          return
        }
        const res = await createPointMapping(values)
        if (res.code === 200) {
          message.success('创建成功')
          saved = true
        } else {
          message.error(formatError({ message: res.message }, '创建失败'))
        }
      }
      // 保存失败时保留弹窗与用户输入，便于直接重试
      if (!saved) return
      setModalOpen(false)
      form.resetFields()
      setEditingId(null)
      queryClient.invalidateQueries({ queryKey: ['pressure-point-mappings'] })
    } catch {
      // validation error
    }
  }

  const handleEdit = (record: PointMapping) => {
    setEditingId(record.id)
    form.setFieldsValue({
      point_id: record.point_id,
      area: record.area,
      standard_pressure: record.standard_pressure,
    })
    setModalOpen(true)
  }

  const handleDelete = async (id: string) => {
    const res = await deletePointMapping(id)
    if (res.code === 200) {
      message.success('删除成功')
      queryClient.invalidateQueries({ queryKey: ['pressure-point-mappings'] })
    }
  }

  const handleFilterChange = (key: string, value: unknown) => {
    if (key === 'area') setArea((value as string) || undefined)
    setPage(1)
  }

  const handleResetFilters = () => {
    setArea(undefined)
    setKeyword(undefined)
    setKeywordInput('')
    setPage(1)
  }

  const columns: DataTableColumn<PointMapping>[] = [
    { title: '位点编号', dataIndex: 'point_id', key: 'point_id', width: 150, mono: true },
    { title: '区域', dataIndex: 'area', key: 'area', width: 120 },
    {
      title: '标准压差 (Pa)',
      dataIndex: 'standard_pressure',
      key: 'standard_pressure',
      width: 130,
      align: 'center',
    },
    {
      title: '操作',
      key: 'action',
      width: 120,
      fixed: 'right',
      render: (_: unknown, record: PointMapping) => (
        <Space size="small">
          <Button
            type="link"
            size="small"
            icon={<EditOutlined />}
            onClick={() => handleEdit(record)}
          />
          <Popconfirm title="确认删除？" onConfirm={() => handleDelete(record.id)}>
            <Button type="link" danger size="small" icon={<DeleteOutlined />} />
          </Popconfirm>
        </Space>
      ),
    },
  ]

  return (
    <PageContainer variant="list">
      <PageHeader title="位点管理" />

      <DataTable<PointMapping>
        tableId="production-pressure-points"
        columns={columns}
        dataSource={mappings}
        rowKey="id"
        loading={loading}
        serverSide
        toolbarExtra={
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => {
              setEditingId(null)
              form.resetFields()
              setModalOpen(true)
            }}
          >
            新增位点
          </Button>
        }
        search={{
          value: keywordInput,
          onChange: setKeywordInput,
          onSearch: (value) => {
            setKeyword(value || undefined)
            setPage(1)
          },
          placeholder: '搜索位点编号',
        }}
        filters={[
          {
            key: 'area',
            label: '区域',
            type: 'select',
            options: AREA_OPTIONS.map((a) => ({ value: a, label: a })),
          },
        ]}
        filterValues={{ area }}
        onFilterChange={handleFilterChange}
        onResetFilters={handleResetFilters}
        onRefresh={() => queryClient.invalidateQueries({ queryKey: ['pressure-point-mappings'] })}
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

      <Modal
        title={editingId ? '编辑位点' : '新增位点'}
        open={modalOpen}
        onOk={handleSubmit}
        onCancel={() => {
          setModalOpen(false)
          setEditingId(null)
          form.resetFields()
        }}
        destroyOnHidden
      >
        <Form form={form} layout="vertical">
          <Form.Item
            name="point_id"
            label="位点编号"
            rules={[{ required: true, message: '请输入位点编号' }]}
          >
            <Input placeholder="如 PD-0101" disabled={!!editingId} />
          </Form.Item>
          <Form.Item
            name="area"
            label="区域"
            rules={[{ required: true, message: '请选择区域' }]}
          >
            <Select options={AREA_OPTIONS.map((a) => ({ value: a, label: a }))} placeholder="选择区域" />
          </Form.Item>
          <Form.Item
            name="standard_pressure"
            label="标准压差 (Pa)"
            rules={[{ required: true, message: '请输入标准压差' }]}
          >
            <InputNumber style={{ width: '100%' }} placeholder="如 15" />
          </Form.Item>
        </Form>
      </Modal>
    </PageContainer>
  )
}