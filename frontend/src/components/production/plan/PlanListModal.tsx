'use client'

import { useEffect } from 'react'
import { Form, Modal } from 'antd'
import type { components } from '@/types/generated/schema'
import { PlanHeadFormFields, planHeadFormValuesToPayload, planHeadToFormValues, type PlanHeadFormValues } from './PlanHeadFormFields'

type PlanSchemas = components['schemas']

export interface PlanListModalProps {
  open: boolean
  plan: PlanSchemas['PlanHeadResponse'] | null
  submitting: boolean
  onCancel: () => void
  onSubmit: (payload: PlanSchemas['PlanHeadCreate']) => void
}

export function PlanListModal({ open, plan, submitting, onCancel, onSubmit }: PlanListModalProps) {
  const [form] = Form.useForm<PlanHeadFormValues>()

  useEffect(() => {
    if (!open) return
    form.resetFields()
    form.setFieldsValue(planHeadToFormValues(plan))
  }, [open, plan, form])

  const handleOk = async () => {
    const values = await form.validateFields()
    onSubmit(planHeadFormValuesToPayload(values))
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
        <PlanHeadFormFields plan={plan} />
      </Form>
    </Modal>
  )
}
