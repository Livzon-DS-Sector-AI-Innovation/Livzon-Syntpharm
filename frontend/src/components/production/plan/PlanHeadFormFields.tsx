'use client'

import { DatePicker, Form, Input, Select } from 'antd'
import dayjs, { type Dayjs } from 'dayjs'
import type { components } from '@/types/generated/schema'
import { PLAN_PERIOD_TYPE, statusFilterOptions } from '@/lib/production/status-map'

type PlanSchemas = components['schemas']

export interface PlanHeadFormValues {
  plan_no: string
  plan_name?: string | null
  plan_month?: Dayjs
  period_start?: Dayjs
  period_end?: Dayjs
  period_type: string
  notes?: string | null
}

/** 计划头响应 → 表单初始值 */
export function planHeadToFormValues(plan?: PlanSchemas['PlanHeadResponse'] | null): PlanHeadFormValues {
  if (!plan) {
    return {
      plan_no: '',
      plan_name: '',
      plan_month: undefined,
      period_start: undefined,
      period_end: undefined,
      period_type: 'natural_month',
      notes: '',
    }
  }
  return {
    plan_no: plan.plan_no,
    plan_name: plan.plan_name ?? '',
    plan_month: plan.plan_month ? dayjs(`${plan.plan_month}-01`) : undefined,
    period_start: plan.period_start ? dayjs(plan.period_start) : undefined,
    period_end: plan.period_end ? dayjs(plan.period_end) : undefined,
    period_type: plan.period_type ?? 'natural_month',
    notes: plan.notes ?? '',
  }
}

/** 表单值 → 计划头提交入参 */
export function planHeadFormValuesToPayload(values: PlanHeadFormValues): PlanSchemas['PlanHeadCreate'] {
  return {
    plan_no: values.plan_no,
    plan_name: values.plan_name ?? undefined,
    plan_month: values.plan_month ? values.plan_month.format('YYYY-MM') : undefined,
    period_start: values.period_start ? values.period_start.format('YYYY-MM-DD') : '',
    period_end: values.period_end ? values.period_end.format('YYYY-MM-DD') : '',
    period_type: values.period_type as PlanSchemas['PlanHeadCreate']['period_type'],
    notes: values.notes || null,
    copy_from_previous: false,
  }
}

/** 计划头共享表单字段（列表新建弹窗与详情页内联编辑共用） */
export function PlanHeadFormFields({
  plan,
  showPlanMonth = false,
}: {
  plan?: PlanSchemas['PlanHeadResponse'] | null
  showPlanMonth?: boolean
}) {
  return (
    <>
      {showPlanMonth && (
        <Form.Item name="plan_month" label="计划月份" rules={[{ required: true, message: '请选择计划月份' }]}>
          <DatePicker style={{ width: '100%' }} picker="month" format="YYYY-MM" placeholder="例：2026-12" />
        </Form.Item>
      )}
      <Form.Item name="plan_no" label="计划编号" rules={[{ required: true, message: '请输入计划编号' }]}>
        <Input placeholder="例：PRD-PLAN-202612-000" disabled={!!plan} />
      </Form.Item>
      <Form.Item name="plan_name" label="计划名称">
        <Input placeholder="例：2026 年 12 月生产计划" />
      </Form.Item>
      <div className="grid grid-cols-2 gap-4">
        <Form.Item name="period_start" label="周期开始" rules={[{ required: true, message: '请选择周期开始' }]}>
          <DatePicker style={{ width: '100%' }} format="YYYY-MM-DD" placeholder="例：2026-12-01" />
        </Form.Item>
        <Form.Item
          name="period_end"
          label="周期结束"
          rules={[
            { required: true, message: '请选择周期结束' },
            ({ getFieldValue }) => ({
              validator(_, value) {
                const start = getFieldValue('period_start') as Dayjs | undefined
                if (!value || !start || !value.isBefore(start)) return Promise.resolve()
                return Promise.reject(new Error('周期结束不能早于周期开始'))
              },
            }),
          ]}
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
    </>
  )
}
