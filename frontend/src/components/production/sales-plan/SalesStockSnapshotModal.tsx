'use client'

import { useState } from 'react'
import { Button, Form, Input, InputNumber, Modal, Select, Typography } from 'antd'
import { PlusOutlined } from '@ant-design/icons'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { DataTable, StatusBadge, type DataTableColumn } from '@/components/ui'
import type { components } from '@/types/generated/schema'
import { queryKeys } from '@/lib/query/keys'
import { fetchProductCatalog, fetchStockSnapshots } from '@/lib/api/client/production'
import { PRODUCT_STANDARD, productionStatusMeta } from '@/lib/production/status-map'
import { usePermission } from '@/hooks/usePermission'
import { PERM } from '@/lib/permissions/codes'
import { createStockSnapshot, updateStockSnapshot } from '@/actions/production'

type Schemas = components['schemas']
type Snapshot = Schemas['StockSnapshotResponse']

function formatKg(value: string | null | undefined): string {
  if (value === null || value === undefined) return '—'
  return Number(value).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

export interface SalesStockSnapshotModalProps {
  open: boolean
  planId: string
  planMonth?: string
  onCancel: () => void
  onChanged: () => void | Promise<void>
  onError: (message: string) => void
}

/** 结账库存快照台账：按计划月份查看 / 修改 / 手工新增（可供销售 = 结账库存 + 本月产能）。 */
export function SalesStockSnapshotModal({
  open,
  planId,
  planMonth,
  onCancel,
  onChanged,
  onError,
}: SalesStockSnapshotModalProps) {
  const { can } = usePermission()
  const queryClient = useQueryClient()
  const [editForm] = Form.useForm()
  const [createForm] = Form.useForm()
  const [editing, setEditing] = useState<Snapshot | null>(null)
  const [saving, setSaving] = useState(false)

  const { data: snapshots = [], isLoading } = useQuery({
    queryKey: queryKeys.salesStockSnapshots(planMonth),
    queryFn: () => fetchStockSnapshots(planMonth),
    enabled: open,
  })

  const { data: productsData } = useQuery({
    queryKey: queryKeys.planMasterProducts,
    queryFn: () => fetchProductCatalog(),
    enabled: open && !!planMonth && can(PERM.stockSnapshotsCreate),
  })
  const products = productsData?.items ?? []

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: queryKeys.salesStockSnapshots(planMonth) })
    await onChanged()
  }

  const openEdit = (record: Snapshot) => {
    setEditing(record)
  }

  const handleSaveEdit = async () => {
    if (!editing) return
    const values = await editForm.validateFields()
    setSaving(true)
    try {
      const response = await updateStockSnapshot(planId, editing.id, {
        closing_stock_kg: String(values.closing_stock_kg),
        remark: values.remark || null,
      })
      if (response.code === 200) {
        setEditing(null)
        await refresh()
      } else {
        onError(response.message || '保存失败')
      }
    } catch (error) {
      onError(error instanceof Error ? error.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  const handleCreate = async () => {
    if (!planMonth) return
    const values = await createForm.validateFields()
    setSaving(true)
    try {
      const response = await createStockSnapshot(planId, {
        plan_month: planMonth,
        product_id: values.product_id,
        closing_stock_kg: String(values.closing_stock_kg),
        remark: values.remark || null,
      })
      if (response.code === 200) {
        createForm.resetFields()
        await refresh()
      } else {
        onError(response.message || '保存失败')
      }
    } catch (error) {
      onError(error instanceof Error ? error.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  const columns: DataTableColumn<Snapshot>[] = [
    { title: '计划月份', dataIndex: 'plan_month', width: 100 },
    { title: '品名', dataIndex: 'product_name', width: 160 },
    {
      title: '标准',
      dataIndex: 'standard',
      width: 110,
      render: (_, record) => productionStatusMeta(PRODUCT_STANDARD, record.standard).label,
    },
    {
      title: '结账库存(KG)',
      dataIndex: 'closing_stock_kg',
      width: 130,
      className: 'tabular-nums',
      render: (_, record) => formatKg(record.closing_stock_kg),
    },
    {
      title: '来源',
      dataIndex: 'source',
      width: 90,
      render: (_, record) => (
        <StatusBadge tone={record.source === 'import' ? 'info' : 'neutral'}>
          {record.source === 'import' ? '导入' : '手工'}
        </StatusBadge>
      ),
    },
    { title: '备注', dataIndex: 'remark', width: 160, render: (_, record) => record.remark || '—' },
    {
      title: '操作',
      key: 'action',
      width: 90,
      fixed: 'right',
      render: (_, record) =>
        can(PERM.stockSnapshotsUpdate) ? (
          <Button type="link" size="small" onClick={() => openEdit(record)}>
            编辑
          </Button>
        ) : null,
    },
  ]

  return (
    <>
      <Modal
        title={`结账库存快照${planMonth ? `（${planMonth}）` : ''}`}
        open={open}
        onCancel={onCancel}
        footer={<Button onClick={onCancel}>关闭</Button>}
        width={900}
        destroyOnHidden
      >
        <div className="flex flex-col gap-3">
          <Typography.Text type="secondary">
            结账库存取上月结账时点的成品库存；可供销售 = 结账库存 + 本月产能，修改后自动重算缺口与缺口清单。
          </Typography.Text>
          {planMonth && can(PERM.stockSnapshotsCreate) && (
            <Form form={createForm} layout="inline" className="flex flex-wrap gap-2">
              <Form.Item name="product_id" rules={[{ required: true, message: '请选择产品' }]}>
                <Select
                  showSearch
                  optionFilterProp="label"
                  style={{ width: 220 }}
                  placeholder="产品（品名 + 标准）"
                  options={products.map((item) => ({
                    value: item.id,
                    label: `${item.name} · ${productionStatusMeta(PRODUCT_STANDARD, item.standard).label}`,
                  }))}
                />
              </Form.Item>
              <Form.Item name="closing_stock_kg" rules={[{ required: true, message: '请输入库存' }]}>
                <InputNumber min={0} precision={2} addonAfter="KG" placeholder="结账库存" style={{ width: 170 }} />
              </Form.Item>
              <Form.Item name="remark">
                <Input placeholder="备注" style={{ width: 150 }} />
              </Form.Item>
              <Form.Item>
                <Button
                  type="primary"
                  icon={<PlusOutlined />}
                  loading={saving}
                  onClick={() => void handleCreate()}
                >
                  新增
                </Button>
              </Form.Item>
            </Form>
          )}
          <DataTable<Snapshot>
            tableId="production-sales-stock-snapshots"
            rowKey="id"
            loading={isLoading}
            columns={columns}
            dataSource={snapshots}
            pagination={false}
            showTools={false}
            sortMode="server"
            columnFilterMode="manual"
            scroll={{ x: 900, y: 320 }}
          />
        </div>
      </Modal>

      <Modal
        title={`编辑结账库存${editing ? ` · ${editing.product_name}` : ''}`}
        open={!!editing}
        onOk={() => void handleSaveEdit()}
        onCancel={() => setEditing(null)}
        confirmLoading={saving}
        okText="保存"
        cancelText="取消"
        destroyOnHidden
      >
        <Form
          form={editForm}
          layout="vertical"
          initialValues={{
            closing_stock_kg: editing ? Number(editing.closing_stock_kg) : undefined,
            remark: editing?.remark ?? '',
          }}
        >
          <Form.Item
            name="closing_stock_kg"
            label="结账库存(KG)"
            rules={[{ required: true, message: '请输入结账库存' }]}
          >
            <InputNumber min={0} precision={2} style={{ width: '100%' }} addonAfter="KG" />
          </Form.Item>
          <Form.Item name="remark" label="备注">
            <Input maxLength={200} placeholder="备注" />
          </Form.Item>
        </Form>
      </Modal>
    </>
  )
}
