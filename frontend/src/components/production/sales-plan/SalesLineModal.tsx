'use client'

import { useEffect, useState } from 'react'
import { Form, Input, InputNumber, Modal, Select } from 'antd'
import { useQuery } from '@tanstack/react-query'
import type { components } from '@/types/generated/schema'
import { queryKeys } from '@/lib/query/keys'
import {
  fetchCustomers,
  fetchProductCatalog,
  fetchSalespeople,
} from '@/lib/api/client/production'
import { CUSTOMER_TYPE, PRODUCT_STANDARD, productionStatusMeta } from '@/lib/production/status-map'
import { createSalesLine, updateSalesLine } from '@/actions/production'

type SalesSchemas = components['schemas']
type SalesLine = SalesSchemas['SalesLineResponse']

export interface SalesLineModalProps {
  open: boolean
  planId: string
  line: SalesLine | null
  /** 计划已批准：产品 / 客户 / 业务员 / 计划数量 不可改 */
  lockedStructural: boolean
  onCancel: () => void
  onSaved: () => void
  onError: (message: string) => void
}

export function SalesLineModal({
  open,
  planId,
  line,
  lockedStructural,
  onCancel,
  onSaved,
  onError,
}: SalesLineModalProps) {
  const [form] = Form.useForm()
  const [saving, setSaving] = useState(false)

  // 与主数据页共用 queryKey，缓存形状统一为 { items, total }，使用处取 items
  const { data: productsData } = useQuery({
    queryKey: queryKeys.planMasterProducts,
    queryFn: () => fetchProductCatalog(),
    enabled: open,
  })
  const { data: customersData } = useQuery({
    queryKey: queryKeys.planMasterCustomers,
    queryFn: () => fetchCustomers(),
    enabled: open,
  })
  // 业务员选择器读 production.salespeople 档案（外部业务员无系统账号，见开发计划 §4.3 例外）
  const { data: salespeopleData } = useQuery({
    queryKey: queryKeys.planMasterSalespeople,
    queryFn: () => fetchSalespeople(),
    enabled: open,
  })
  const products = productsData?.items ?? []
  const customers = customersData?.items ?? []
  const salespeople = salespeopleData?.items ?? []

  useEffect(() => {
    if (!open) return
    form.resetFields()
    if (line) {
      form.setFieldsValue({
        product_id: line.product_id,
        customer_id: line.customer_id,
        salesperson_id: line.salesperson_id,
        planned_qty_kg: Number(line.planned_qty_kg),
        delivered_qty_kg: Number(line.delivered_qty_kg),
        batch_ref: line.batch_ref ?? '',
        remark: line.remark ?? '',
      })
    } else {
      form.setFieldsValue({ delivered_qty_kg: 0 })
    }
  }, [open, line, form])

  const handleOk = async () => {
    const values = await form.validateFields()
    setSaving(true)
    try {
      let response
      if (line) {
        const payload: SalesSchemas['SalesLineUpdate'] = {
          delivered_qty_kg: values.delivered_qty_kg ?? 0,
          batch_ref: values.batch_ref || null,
          remark: values.remark || null,
        }
        if (!lockedStructural) {
          payload.product_id = values.product_id
          payload.customer_id = values.customer_id
          payload.salesperson_id = values.salesperson_id
          payload.planned_qty_kg = values.planned_qty_kg
        }
        response = await updateSalesLine(line.id, payload)
      } else {
        response = await createSalesLine(planId, {
          product_id: values.product_id,
          customer_id: values.customer_id,
          salesperson_id: values.salesperson_id,
          planned_qty_kg: values.planned_qty_kg,
          delivered_qty_kg: values.delivered_qty_kg ?? 0,
          batch_ref: values.batch_ref || null,
          remark: values.remark || null,
        })
      }
      if (response.code === 200) {
        onSaved()
      } else {
        onError(response.message || '保存失败')
      }
    } catch (error) {
      onError(error instanceof Error ? error.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      title={line ? '编辑销售明细' : '新增销售明细'}
      open={open}
      onOk={handleOk}
      onCancel={onCancel}
      confirmLoading={saving}
      width={560}
      okText="确认"
      cancelText="取消"
      destroyOnHidden
    >
      <Form form={form} layout="vertical">
        <Form.Item
          name="product_id"
          label="产品"
          extra="品名与标准取产品档案快照"
          rules={[{ required: true, message: '请选择产品' }]}
        >
          <Select
            showSearch
            optionFilterProp="label"
            disabled={!!line && lockedStructural}
            options={products.map((item) => ({
              value: item.id,
              label: `${item.name} · ${productionStatusMeta(PRODUCT_STANDARD, item.standard).label}`,
            }))}
            placeholder="选择产品"
          />
        </Form.Item>
        <Form.Item
          name="customer_id"
          label="客户"
          rules={[{ required: true, message: '请选择客户' }]}
        >
          <Select
            showSearch
            optionFilterProp="label"
            disabled={!!line && lockedStructural}
            options={customers.map((item) => ({
              value: item.id,
              label: `${item.name}（${productionStatusMeta(CUSTOMER_TYPE, item.customer_type).label}）`,
            }))}
            placeholder="选择客户"
          />
        </Form.Item>
        <Form.Item
          name="salesperson_id"
          label="业务员"
          rules={[{ required: true, message: '请选择业务员' }]}
        >
          <Select
            showSearch
            optionFilterProp="label"
            disabled={!!line && lockedStructural}
            options={salespeople.map((item) => ({ value: item.id, label: item.name }))}
            placeholder="选择业务员"
          />
        </Form.Item>
        <div className="grid grid-cols-2 gap-4">
          <Form.Item
            name="planned_qty_kg"
            label="计划数量"
            rules={[{ required: true, message: '请输入计划数量' }]}
          >
            <InputNumber
              min={0.01}
              precision={2}
              addonAfter="KG"
              style={{ width: '100%' }}
              disabled={!!line && lockedStructural}
            />
          </Form.Item>
          <Form.Item name="delivered_qty_kg" label="已发数量">
            <InputNumber min={0} precision={2} addonAfter="KG" style={{ width: '100%' }} />
          </Form.Item>
        </div>
        <Form.Item name="batch_ref" label="批次号">
          <Input maxLength={64} placeholder="例：B20261201" />
        </Form.Item>
        <Form.Item name="remark" label="备注">
          <Input.TextArea rows={2} placeholder="填写备注" />
        </Form.Item>
      </Form>
    </Modal>
  )
}
