'use client'

import { useAppError } from '@/components/common/AppErrorProvider'
import { formatError } from '@/lib/errors'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button, Input, Modal, Form } from 'antd'
import { PlusOutlined, DeleteOutlined, EditOutlined } from '@ant-design/icons'
import { fetchGiftInventories } from '@/lib/api/client/administration/gift-inventory'
import { createGiftInventory, updateGiftInventory, deleteGiftInventory } from '@/actions/administration'
import {
  DataTable,
  PageContainer,
  PageHeader,
  StatusBadge,
  type DataTableColumn,
  type StatusTone,
} from '@/components/ui'

const STATUS_OPTIONS = [
  { label: '可用', value: '可用' },
  { label: '库存不足', value: '库存不足' },
  { label: '停用', value: '停用' },
]

const STATUS_TONE: Record<string, StatusTone> = {
  可用: 'success',
  库存不足: 'warning',
  停用: 'error',
}

interface GiftInventory {
  id: string
  name: string
  specification?: string
  unit: string
  opening_stock: number
  incoming_qty?: number
  closing_stock: number
  unit_price?: number
  total_amount?: number
  status: string
}

export default function ItemLedgerPage() {
  const { message, modal } = useAppError()
  const [keyword, setKeyword] = useState('')
  const [statusFilter, setStatusFilter] = useState<string | undefined>()
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<GiftInventory | null>(null)
  const [form] = Form.useForm()
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)

  const { data: queryData, isLoading, refetch } = useQuery({
    queryKey: ['gift-inventories', { keyword, status: statusFilter, page, pageSize }],
    queryFn: async () => {
      const res = await fetchGiftInventories({
        keyword,
        status: statusFilter,
        page,
        page_size: pageSize,
      })
      return { data: res.data || [], total: res.meta?.total || 0 }
    },
  })

  const data = queryData?.data || []
  const total = queryData?.total || 0

  const handleSave = async (values: GiftInventory) => {
    try {
      if (editing) {
        await updateGiftInventory(editing.id, values as unknown as Record<string, unknown>)
        message.success('更新成功')
      } else {
        await createGiftInventory(values as unknown as Record<string, unknown>)
        message.success('创建成功')
      }
      setModalOpen(false)
      form.resetFields()
      setEditing(null)
      void refetch()
    } catch (err: unknown) {
      message.error(formatError(err, '保存失败'))
    }
  }

  const handleDeleteItems = (records: GiftInventory[], clearSelection: () => void) => {
    if (records.length === 0) return
    modal.confirm({
      title: records.length === 1 ? `确认删除「${records[0].name}」？` : `确认批量删除 ${records.length} 条物品记录？`,
      okText: '删除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        let succeeded = 0
        let failed = 0
        for (const item of records) {
          try {
            await deleteGiftInventory(item.id)
            succeeded++
          } catch {
            failed++
          }
        }
        if (failed === 0) {
          message.success(`成功删除 ${succeeded} 条记录`)
        } else {
          message.warning(`删除完成：${succeeded} 条成功，${failed} 条失败`)
        }
        clearSelection()
        void refetch()
      },
    })
  }

  const columns: DataTableColumn<GiftInventory>[] = [
    { title: '物品名称', dataIndex: 'name', key: 'name' },
    { title: '规格', dataIndex: 'specification', key: 'specification', render: (v) => v || '—' },
    { title: '计量单位', dataIndex: 'unit', key: 'unit', width: 96 },
    { title: '月初库存', dataIndex: 'opening_stock', key: 'opening_stock', width: 100, align: 'right', mono: true },
    { title: '本期入库/领用', dataIndex: 'incoming_qty', key: 'incoming_qty', width: 125, align: 'right', mono: true },
    { title: '月底库存', dataIndex: 'closing_stock', key: 'closing_stock', width: 100, align: 'right', mono: true },
    {
      title: '单价',
      dataIndex: 'unit_price',
      key: 'unit_price',
      width: 100,
      align: 'right',
      mono: true,
      render: (v: number) => (v != null ? v.toFixed(2) : '—'),
    },
    {
      title: '金额',
      dataIndex: 'total_amount',
      key: 'total_amount',
      width: 110,
      align: 'right',
      mono: true,
      render: (v: number) => (v != null ? v.toFixed(2) : '—'),
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 105,
      columnFilter: {
        type: 'select',
        options: STATUS_OPTIONS,
        value: statusFilter,
        onChange: (v) => {
          setStatusFilter(v !== undefined ? String(v) : undefined)
          setPage(1)
        },
      },
      render: (status: string) => (
        <StatusBadge tone={STATUS_TONE[status] || 'neutral'}>{status}</StatusBadge>
      ),
    },
  ]

  return (
    <PageContainer variant="list">
      <PageHeader
        title="物品台账"
        actions={
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => {
              setEditing(null)
              form.resetFields()
              setModalOpen(true)
            }}
          >
            新增物品
          </Button>
        }
      />

      <DataTable<GiftInventory>
        tableId="admin-gift-ledger"
        rowKey="id"
        columns={columns}
        dataSource={data}
        loading={isLoading}
        columnFilterMode="manual"
        onRefresh={() => void refetch()}
        selectable
        renderSingleActions={(record, { clearSelection }) => (
          <>
            <Button
              size="small"
              type="primary"
              icon={<EditOutlined />}
              onClick={() => {
                setEditing(record)
                form.setFieldsValue(record)
                setModalOpen(true)
              }}
            >
              编辑
            </Button>
            <Button
              size="small"
              danger
              icon={<DeleteOutlined />}
              onClick={() => handleDeleteItems([record], clearSelection)}
            >
              删除
            </Button>
          </>
        )}
        renderBatchActions={(records, { clearSelection }) => (
          <Button
            size="small"
            danger
            icon={<DeleteOutlined />}
            onClick={() => handleDeleteItems(records, clearSelection)}
          >
            批量删除 ({records.length})
          </Button>
        )}
        search={{
          value: keyword,
          onChange: (val) => {
            setKeyword(val)
            setPage(1)
          },
          placeholder: '搜索物品名称',
        }}
        onResetFilters={() => {
          setKeyword('')
          setStatusFilter(undefined)
          setPage(1)
        }}
        pagination={{
          current: page,
          pageSize,
          total,
          onChange: (p, ps) => {
            setPage(p)
            setPageSize(ps)
          },
        }}
      />

      <Modal
        open={modalOpen}
        title={editing ? '编辑物品' : '新增物品'}
        onCancel={() => {
          setModalOpen(false)
          setEditing(null)
          form.resetFields()
        }}
        onOk={() => form.submit()}
        destroyOnHidden
      >
        <Form form={form} layout="vertical" onFinish={handleSave}>
          <Form.Item name="name" label="物品名称" rules={[{ required: true, message: '请输入物品名称' }]}>
            <Input />
          </Form.Item>
          <Form.Item name="specification" label="规格">
            <Input />
          </Form.Item>
          <Form.Item name="unit" label="计量单位">
            <Input placeholder="如：支、瓶、箱" />
          </Form.Item>
          <Form.Item name="opening_stock" label="月初库存" rules={[{ required: true, message: '请输入月初库存' }]}>
            <Input type="number" min={0} />
          </Form.Item>
          <Form.Item name="incoming_qty" label="本期入库/领用数量">
            <Input type="number" />
          </Form.Item>
          <Form.Item name="closing_stock" label="月底库存" rules={[{ required: true, message: '请输入月底库存' }]}>
            <Input type="number" min={0} />
          </Form.Item>
          <Form.Item name="unit_price" label="单价">
            <Input type="number" min={0} step={0.01} />
          </Form.Item>
          <Form.Item name="total_amount" label="金额">
            <Input type="number" min={0} step={0.01} />
          </Form.Item>
          <Form.Item name="status" label="状态" initialValue="可用">
            <Input placeholder="可用 / 库存不足 / 停用" />
          </Form.Item>
          <Form.Item name="remarks" label="备注">
            <Input.TextArea />
          </Form.Item>
        </Form>
      </Modal>
    </PageContainer>
  )
}
