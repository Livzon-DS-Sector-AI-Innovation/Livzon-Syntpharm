'use client'

import type { ReactNode } from 'react'
import { Button, DatePicker, Form, Input, Space } from 'antd'
import { EditOutlined } from '@ant-design/icons'
import dayjs, { type Dayjs } from 'dayjs'
import { UserLabel } from '@/components/common/UserAvatar'
import type { components } from '@/types/generated/schema'
import { formatDateTime, formatYearMonth } from '@/lib/production/plan-format'

type SalesSchemas = components['schemas']
type SalesHead = SalesSchemas['SalesPlanHeadResponse']

export interface SalesPlanInfoPanelProps {
  plan: SalesHead | undefined
  canEdit: boolean
  editing: boolean
  saving: boolean
  onEdit: () => void
  onCancel: () => void
  onSubmit: (payload: SalesSchemas['SalesPlanHeadUpdate']) => void
}

interface EditFormValues {
  plan_month: Dayjs
  remark?: string
}

function renderPerson(name?: string | null, at?: string | null): ReactNode {
  if (!name) return '—'
  return (
    <span className="inline-flex min-w-0 items-center gap-2">
      <UserLabel name={name} avatarSize={20} />
      {at && (
        <span className="shrink-0 text-[length:var(--fs-caption)] tabular-nums text-[var(--text-tertiary)]">
          {formatDateTime(at)}
        </span>
      )}
    </span>
  )
}

function SalesPlanInfoEditForm({
  plan,
  saving,
  onCancel,
  onSubmit,
}: {
  plan: SalesHead
  saving: boolean
  onCancel: () => void
  onSubmit: (payload: SalesSchemas['SalesPlanHeadUpdate']) => void
}) {
  const [form] = Form.useForm<EditFormValues>()

  const handleSave = async () => {
    const values = await form.validateFields()
    onSubmit({
      plan_month: values.plan_month.format('YYYY-MM'),
      remark: values.remark?.trim() ? values.remark.trim() : null,
    })
  }

  return (
    <Form
      form={form}
      layout="vertical"
      initialValues={{
        plan_month: dayjs(`${plan.plan_month}-01`),
        remark: plan.remark ?? '',
      }}
    >
      <div className="grid grid-cols-1 gap-x-4 sm:grid-cols-2">
        <Form.Item label="计划编号">
          <span className="font-mono font-medium">{plan.plan_no}</span>
        </Form.Item>
        <Form.Item
          name="plan_month"
          label="计划月份"
          rules={[{ required: true, message: '请选择计划月份' }]}
        >
          <DatePicker picker="month" format="YYYY-MM" style={{ width: '100%' }} />
        </Form.Item>
      </div>
      <Form.Item name="remark" label="备注">
        <Input.TextArea rows={3} placeholder="备注" />
      </Form.Item>
      <Space size="small">
        <Button type="primary" loading={saving} onClick={() => void handleSave()}>
          保存
        </Button>
        <Button onClick={onCancel} disabled={saving}>
          取消
        </Button>
      </Space>
    </Form>
  )
}

/** 销售计划详情页「计划信息」：只读展示，可编辑状态原位展开内联表单（参照生产计划 PlanInfoPanel）。 */
export function SalesPlanInfoPanel({
  plan,
  canEdit,
  editing,
  saving,
  onEdit,
  onCancel,
  onSubmit,
}: SalesPlanInfoPanelProps) {
  if (editing && canEdit && plan) {
    return (
      <section className="rounded-[var(--radius-panel)] border border-[var(--color-hairline)] bg-[var(--bg-surface)] px-4 py-3">
        <h2 className="m-0 mb-3 text-[length:var(--fs-title)] font-semibold text-[var(--color-ink)]">编辑计划信息</h2>
        <SalesPlanInfoEditForm plan={plan} saving={saving} onCancel={onCancel} onSubmit={onSubmit} />
      </section>
    )
  }

  const items: { label: string; value: ReactNode; title?: string }[] = [
    { label: '计划编号', value: plan?.plan_no ?? '—' },
    { label: '计划月份', value: plan ? formatYearMonth(plan.plan_month) : '—' },
    { label: '版本', value: plan ? `v${plan.version ?? 1}` : '—' },
    { label: '制表人', value: renderPerson(plan?.prepared_by_name, plan?.prepared_at) },
    { label: '批准人', value: renderPerson(plan?.approved_by_name, plan?.approved_at) },
    {
      label: '备注',
      value: plan?.remark || '—',
      title: plan?.remark ?? undefined,
    },
  ]

  return (
    <section
      aria-label="计划摘要"
      className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 rounded-[var(--radius-panel)] border border-[var(--color-hairline)] bg-[var(--color-canvas)] px-6 py-4"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-8 gap-y-2">
        {items.map((item) => (
          <dl key={item.label} className="m-0 flex min-w-0 items-center gap-2">
            <dt className="shrink-0 text-[length:var(--fs-body)] text-[var(--text-secondary)]">{item.label}</dt>
            <dd
              title={item.title}
              className="m-0 min-w-0 max-w-[320px] truncate text-[length:var(--fs-body)] font-medium text-[var(--color-ink)]"
            >
              {item.value}
            </dd>
          </dl>
        ))}
      </div>
      {canEdit && (
        <Button size="small" icon={<EditOutlined />} className="shrink-0" onClick={onEdit}>
          编辑计划信息
        </Button>
      )}
    </section>
  )
}
