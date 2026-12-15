'use client'

import { useEffect, useState } from 'react'
import { Form, Input, InputNumber, Modal, Select } from 'antd'
import { useQuery } from '@tanstack/react-query'
import type { components } from '@/types/generated/schema'
import { queryKeys } from '@/lib/query/keys'
import { fetchProductCatalog } from '@/lib/api/client/production'
import {
  SALES_BLANK_STATUS,
  PRODUCT_STANDARD,
  productionStatusMeta,
  statusFilterOptions,
} from '@/lib/production/status-map'
import { createSalesSummary, updateSalesSummary } from '@/actions/production'

type SalesSchemas = components['schemas']
type SummaryRow = SalesSchemas['SalesSummaryRow']

function toNumber(value: string | null | undefined): number | null {
  if (value === null || value === undefined) return null
  return Number(value)
}

export interface SalesSummaryModalProps {
  open: boolean
  planId: string
  row: SummaryRow | null
  onCancel: () => void
  onSaved: () => void
  onError: (message: string) => void
}

export function SalesSummaryModal({ open, planId, row, onCancel, onSaved, onError }: SalesSummaryModalProps) {
  const [form] = Form.useForm()
  const [saving, setSaving] = useState(false)

  const { data: products = [] } = useQuery({
    queryKey: queryKeys.planMasterProducts,
    queryFn: () => fetchProductCatalog().then((res) => res.items),
    enabled: open && !row,
  })

  useEffect(() => {
    if (!open) return
    form.resetFields()
    if (row) {
      form.setFieldsValue({
        sales_qty_kg: Number(row.sales_qty_kg),
        confirmed_qty_kg: Number(row.confirmed_qty_kg),
        pending_qty_kg: Number(row.pending_qty_kg),
        closing_stock_kg: toNumber(row.closing_stock_kg),
        capacity_qty_kg: toNumber(row.capacity_qty_kg),
        last_month_inbound_kg: toNumber(row.last_month_inbound_kg),
        diff_note: row.diff_note ?? '',
        blank_status: row.blank_status ?? undefined,
        row_remark: row.row_remark ?? '',
      })
    } else {
      form.setFieldsValue({ blank_status: 'not_applicable' })
    }
  }, [open, row, form])

  const handleOk = async () => {
    const values = await form.validateFields()
    setSaving(true)
    try {
      let response
      if (row) {
        response = await updateSalesSummary(row.id, {
          sales_qty_kg: values.sales_qty_kg ?? 0,
          confirmed_qty_kg: values.confirmed_qty_kg ?? 0,
          pending_qty_kg: values.pending_qty_kg ?? 0,
          closing_stock_kg: values.closing_stock_kg ?? null,
          capacity_qty_kg: values.capacity_qty_kg ?? null,
          last_month_inbound_kg: values.last_month_inbound_kg ?? null,
          diff_note: values.diff_note || null,
          blank_status: values.blank_status ?? null,
          row_remark: values.row_remark || null,
        })
      } else {
        response = await createSalesSummary(planId, {
          product_id: values.product_id,
          blank_status: values.blank_status,
          closing_stock_kg: values.closing_stock_kg ?? null,
          capacity_qty_kg: values.capacity_qty_kg ?? null,
          last_month_inbound_kg: values.last_month_inbound_kg ?? null,
          row_remark: values.row_remark || null,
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
      title={row ? `维护汇总行：${row.product_name}` : '新增空白汇总行'}
      open={open}
      onOk={handleOk}
      onCancel={onCancel}
      confirmLoading={saving}
      width={620}
      okText="确认"
      cancelText="取消"
      destroyOnHidden
    >
      {row ? (
        <div className="mb-3 grid grid-cols-2 gap-x-4 gap-y-1 rounded-[6px] bg-[var(--surface-sunken)] p-3 text-[12px] text-[var(--text-secondary)]">
          <div>明细合计：{Number(row.detail_qty_kg).toLocaleString()} KG</div>
          <div>内供+关联方+自用：{Number(row.internal_related_qty_kg).toLocaleString()} KG</div>
          <div>对外销量：{Number(row.external_qty_kg).toLocaleString()} KG</div>
          <div>本月可供销售：{Number(row.available_qty_kg).toLocaleString()} KG（公式生成）</div>
          <div>缺口：{Number(row.gap_qty_kg).toLocaleString()} KG（公式生成）</div>
          <div>差异率 &gt;5% 或差异量 &gt;1000KG 会标红提示</div>
        </div>
      ) : null}
      <Form form={form} layout="vertical">
        {!row && (
          <Form.Item
            name="product_id"
            label="产品（品名 + 标准，standard 取产品档案标准）"
            rules={[{ required: true, message: '请选择产品' }]}
          >
            <Select
              showSearch
              optionFilterProp="label"
              options={products.map((item) => ({
                value: item.id,
                label: `${item.name} · ${productionStatusMeta(PRODUCT_STANDARD, item.standard).label}`,
              }))}
              placeholder="选择产品"
            />
          </Form.Item>
        )}
        {row && (
          <div className="grid grid-cols-3 gap-4">
            <Form.Item name="sales_qty_kg" label="销量（默认=明细合计，可覆盖）">
              <InputNumber min={0} precision={2} addonAfter="KG" style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item name="confirmed_qty_kg" label="已定">
              <InputNumber min={0} precision={2} addonAfter="KG" style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item name="pending_qty_kg" label="待定">
              <InputNumber min={0} precision={2} addonAfter="KG" style={{ width: '100%' }} />
            </Form.Item>
          </div>
        )}
        <div className="grid grid-cols-3 gap-4">
          <Form.Item name="closing_stock_kg" label="结账库存">
            <InputNumber min={0} precision={2} addonAfter="KG" style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="capacity_qty_kg" label="本月产能">
            <InputNumber min={0} precision={2} addonAfter="KG" style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="last_month_inbound_kg" label="上月实际入库">
            <InputNumber min={0} precision={2} addonAfter="KG" style={{ width: '100%' }} />
          </Form.Item>
        </div>
        <Form.Item
          name="blank_status"
          label="空白行状态（销量为 0 的空白行必填）"
          rules={[{ required: !row, message: '空白行必须选择状态' }]}
        >
          <Select allowClear options={statusFilterOptions(SALES_BLANK_STATUS)} placeholder="选择状态" />
        </Form.Item>
        {row && (
          <Form.Item name="diff_note" label="差异说明（销量/已定待定与明细不一致时必填）">
            <Input.TextArea rows={2} placeholder="例：意向客户 1000KG 未计入明细" />
          </Form.Item>
        )}
        <Form.Item name="row_remark" label="行备注">
          <Input.TextArea rows={2} placeholder="选填" />
        </Form.Item>
      </Form>
    </Modal>
  )
}
