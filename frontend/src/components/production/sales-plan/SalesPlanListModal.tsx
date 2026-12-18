'use client'

import { useEffect, useRef } from 'react'
import { DatePicker, Form, Input, Modal } from 'antd'
import dayjs, { type Dayjs } from 'dayjs'
import { useQuery } from '@tanstack/react-query'
import type { components } from '@/types/generated/schema'
import { getNextSalesPlanNo } from '@/actions/production'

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
  const autoPlanNoRef = useRef('')
  const watchedMonth = Form.useWatch('plan_month', form) as Dayjs | undefined
  const monthKey = !plan && open && watchedMonth ? watchedMonth.format('YYYY-MM') : undefined

  // 参照生产计划：新建时按月份取下一个编号预填（SAL-PLAN-YYYYMM-NNN），用户可手改；切月时手改过的编号保留
  const { data: nextPlanNo, isFetching: loadingNo } = useQuery({
    queryKey: ['sales-plan-next-no', monthKey],
    queryFn: async () => {
      const response = await getNextSalesPlanNo(monthKey ?? '')
      return response.code === 200 ? (response.data as unknown as { plan_no: string }).plan_no : null
    },
    enabled: Boolean(monthKey),
    staleTime: 0,
    gcTime: 0,
  })

  useEffect(() => {
    if (!open) return
    form.resetFields()
    autoPlanNoRef.current = ''
    if (plan) {
      form.setFieldsValue({
        plan_no: plan.plan_no,
        plan_month: dayjs(`${plan.plan_month}-01`),
        remark: plan.remark ?? '',
      })
      autoPlanNoRef.current = plan.plan_no
    } else {
      form.setFieldsValue({ plan_month: dayjs() })
    }
  }, [open, plan, form])

  useEffect(() => {
    if (!monthKey || !nextPlanNo) return
    const current = form.getFieldsValue()
    const manualEdited = current.plan_no && current.plan_no !== autoPlanNoRef.current
    if (!manualEdited) {
      form.setFieldsValue({ plan_no: nextPlanNo })
    }
    autoPlanNoRef.current = nextPlanNo
  }, [monthKey, nextPlanNo, form])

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
      confirmLoading={submitting || loadingNo}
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
          <Input placeholder="SAL-PLAN-YYYYMM-000" disabled={!!plan} />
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
