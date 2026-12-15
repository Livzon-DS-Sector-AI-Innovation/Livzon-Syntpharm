'use client'

import { useEffect } from 'react'
import { DatePicker, Form, Input, Modal, Select } from 'antd'
import dayjs from 'dayjs'
import type { components } from '@/types/generated/schema'
import { PLAN_PERIOD_TYPE, statusFilterOptions } from '@/lib/production/status-map'

type PlanSchemas = components['schemas']

export interface PlanListModalProps {
  open: boolean
  plan: PlanSchemas['PlanHeadResponse'] | null
  submitting: boolean
  onCancel: () => void
  onSubmit: (payload: PlanSchemas['PlanHeadCreate']) => void
}

export function PlanListModal({ open, plan, submitting, onCancel, onSubmit }: PlanListModalProps) {
  const [form] = Form.useForm()

  useEffect(() => {
    if (!open) return
    form.resetFields()
    if (plan) {
      form.setFieldsValue({
        plan_no: plan.plan_no,
        plan_name: plan.plan_name,
        period_start: dayjs(plan.period_start),
        period_end: dayjs(plan.period_end),
        period_type: plan.period_type ?? 'natural_month',
        notes: plan.notes ?? '',
      })
    } else {
      form.setFieldsValue({ period_type: 'natural_month' })
    }
  }, [open, plan, form])

  const handleOk = async () => {
    const values = await form.validateFields()
    onSubmit({
      plan_no: values.plan_no,
      plan_name: values.plan_name,
      period_start: values.period_start.format('YYYY-MM-DD'),
      period_end: values.period_end.format('YYYY-MM-DD'),
      period_type: values.period_type,
      notes: values.notes || null,
    })
  }

  return (
    <Modal
      title={plan ? '编辑生产计划' : '新建生产计划'}
      open={open}
      onOk={handleOk}
      onCancel={onCancel}
      confirmLoading={submitting}
      width={560}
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
          <Input placeholder="例：PLAN-2026-12-01" disabled={!!plan} />
        </Form.Item>
        <Form.Item name="plan_name" label="计划名称">
          <Input placeholder="例：2026 年 12 月生产计划" />
        </Form.Item>
        <div className="grid grid-cols-2 gap-4">
          <Form.Item
            name="period_start"
            label="周期开始"
            rules={[{ required: true, message: '请选择周期开始' }]}
          >
            <DatePicker style={{ width: '100%' }} format="YYYY-MM-DD" placeholder="例：2026-12-01" />
          </Form.Item>
          <Form.Item
            name="period_end"
            label="周期结束"
            rules={[{ required: true, message: '请选择周期结束' }]}
          >
            <DatePicker style={{ width: '100%' }} format="YYYY-MM-DD" placeholder="例：2026-12-31" />
          </Form.Item>
        </div>
        <Form.Item name="period_type" label="周期口径" rules={[{ required: true }]}>
          <Select options={statusFilterOptions(PLAN_PERIOD_TYPE)} />
        </Form.Item>
        <Form.Item name="notes" label="备注">
          <Input.TextArea rows={3} placeholder="备注" />
        </Form.Item>
      </Form>
    </Modal>
  )
}
