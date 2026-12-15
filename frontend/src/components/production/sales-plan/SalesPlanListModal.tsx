'use client'

import { useEffect } from 'react'
import { DatePicker, Form, Input, Modal } from 'antd'
import dayjs from 'dayjs'
import type { components } from '@/types/generated/schema'

type SalesSchemas = components['schemas']

export interface SalesPlanListModalProps {
  open: boolean
  plan: SalesSchemas['SalesPlanHeadResponse'] | null
  submitting: boolean
  onCancel: () => void
  onSubmit: (payload: SalesSchemas['SalesPlanHeadCreate']) => void
}

export function SalesPlanListModal({ open, plan, submitting, onCancel, onSubmit }: SalesPlanListModalProps) {
  const [form] = Form.useForm()

  useEffect(() => {
    if (!open) return
    form.resetFields()
    if (plan) {
      form.setFieldsValue({
        plan_no: plan.plan_no,
        plan_month: dayjs(`${plan.plan_month}-01`),
        remark: plan.remark ?? '',
      })
    } else {
      form.setFieldsValue({ plan_month: dayjs() })
    }
  }, [open, plan, form])

  const handleOk = async () => {
    const values = await form.validateFields()
    onSubmit({
      plan_no: values.plan_no,
      plan_month: values.plan_month.format('YYYY-MM'),
      remark: values.remark || null,
    })
  }

  return (
    <Modal
      title={plan ? '编辑销售计划' : '新建销售计划'}
      open={open}
      onOk={handleOk}
      onCancel={onCancel}
      confirmLoading={submitting}
      width={520}
      okText="确认"
      cancelText="取消"
      destroyOnHidden
    >
      <Form form={form} layout="vertical">
        <Form.Item
          name="plan_no"
          label="计划编号"
          rules={[{ required: true, message: '请输入计划编号' }]}
        >
          <Input placeholder="例：XS-2026-11" disabled={!!plan} />
        </Form.Item>
        <Form.Item
          name="plan_month"
          label="计划月份"
          rules={[{ required: true, message: '请选择计划月份' }]}
        >
          <DatePicker picker="month" style={{ width: '100%' }} format="YYYY-MM" placeholder="选择月份" />
        </Form.Item>
        <Form.Item name="remark" label="备注">
          <Input.TextArea rows={3} placeholder="备注" />
        </Form.Item>
      </Form>
    </Modal>
  )
}
