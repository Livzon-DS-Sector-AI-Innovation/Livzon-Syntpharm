'use client'

import { useState } from 'react'
import { Button, Form, Space } from 'antd'
import { EditOutlined } from '@ant-design/icons'
import type { components } from '@/types/generated/schema'
import { PLAN_PERIOD_TYPE, productionStatusMeta } from '@/lib/production/status-map'
import { formatPeriodZh } from '@/lib/production/plan-format'
import {
  PlanHeadFormFields,
  planHeadFormValuesToPayload,
  planHeadToFormValues,
  type PlanHeadFormValues,
} from './PlanHeadFormFields'

type PlanSchemas = components['schemas']

export interface PlanInfoPanelProps {
  plan: PlanSchemas['PlanHeadResponse']
  editing: boolean
  canEdit: boolean
  saving: boolean
  onEdit: () => void
  onCancel: () => void
  onSubmit: (payload: PlanSchemas['PlanHeadCreate']) => void
}

function PlanInfoEditForm({
  plan,
  saving,
  onCancel,
  onSubmit,
}: {
  plan: PlanSchemas['PlanHeadResponse']
  saving: boolean
  onCancel: () => void
  onSubmit: (payload: PlanSchemas['PlanHeadCreate']) => void
}) {
  const [form] = Form.useForm<PlanHeadFormValues>()

  const handleSave = async () => {
    const values = await form.validateFields()
    onSubmit(planHeadFormValuesToPayload(values))
  }

  return (
    <Form form={form} layout="vertical" initialValues={planHeadToFormValues(plan)}>
      <PlanHeadFormFields plan={plan} />
      <Space size="small">
        <Button type="primary" loading={saving} onClick={handleSave}>
          保存
        </Button>
        <Button onClick={onCancel} disabled={saving}>
          取消
        </Button>
      </Space>
    </Form>
  )
}

/** 详情页「计划信息」：键值网格排版展示完整计划字段（编号/名称/区间/周期口径/版本/备注），编辑态原位展开表单 */
export function PlanInfoPanel({ plan, editing, canEdit, saving, onEdit, onCancel, onSubmit }: PlanInfoPanelProps) {
  const [notesOpen, setNotesOpen] = useState(false)
  const periodTypeLabel = plan.period_type ? productionStatusMeta(PLAN_PERIOD_TYPE, plan.period_type).label : '—'
  const notes = plan.notes?.trim()
  const longNotes = !!notes && notes.length > 40

  if (editing && canEdit) {
    return (
      <section className="rounded-[var(--radius-panel)] border border-[var(--color-hairline)] bg-[var(--bg-surface)] px-4 py-3">
        <h2 className="m-0 mb-3 text-[length:var(--fs-title)] font-semibold text-[var(--color-ink)]">编辑计划信息</h2>
        <PlanInfoEditForm plan={plan} saving={saving} onCancel={onCancel} onSubmit={onSubmit} />
      </section>
    )
  }

  return (
    <div className="rounded-[var(--radius-panel)] border border-[var(--color-hairline)] bg-[var(--bg-surface)] px-4 py-3">
      <div className="flex items-start justify-between gap-4">
        <dl className="m-0 grid min-w-0 flex-1 grid-cols-1 gap-x-8 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
          <div className="min-w-0">
            <dt className="text-[length:var(--fs-caption)] text-[var(--text-tertiary)]">计划编号</dt>
            <dd className="m-0 mt-0.5 truncate font-mono font-medium">{plan.plan_no}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-[length:var(--fs-caption)] text-[var(--text-tertiary)]">计划名称</dt>
            <dd className="m-0 mt-0.5 break-words">{plan.plan_name || '—'}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-[length:var(--fs-caption)] text-[var(--text-tertiary)]">计划区间</dt>
            <dd className="m-0 mt-0.5">{formatPeriodZh(plan.period_start, plan.period_end)}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-[length:var(--fs-caption)] text-[var(--text-tertiary)]">周期口径</dt>
            <dd className="m-0 mt-0.5">{periodTypeLabel}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-[length:var(--fs-caption)] text-[var(--text-tertiary)]">版本</dt>
            <dd className="m-0 mt-0.5">v{plan.version}</dd>
          </div>
          <div className="min-w-0 sm:col-span-2 lg:col-span-3">
            <dt className="text-[length:var(--fs-caption)] text-[var(--text-tertiary)]">备注</dt>
            <dd className="m-0 mt-0.5 flex min-w-0 items-start gap-2">
              <span className={`min-w-0 ${longNotes && !notesOpen ? 'line-clamp-1' : 'whitespace-pre-wrap'} break-words`}>
                {notes || '—'}
              </span>
              {longNotes && (
                <Button
                  type="link"
                  size="small"
                  className="h-auto shrink-0 px-0 text-[length:var(--fs-body)]"
                  onClick={() => setNotesOpen((prev) => !prev)}
                >
                  {notesOpen ? '收起' : '展开'}
                </Button>
              )}
            </dd>
          </div>
        </dl>
        {canEdit && (
          <Button size="small" icon={<EditOutlined />} className="shrink-0" onClick={onEdit}>
            编辑计划信息
          </Button>
        )}
      </div>
    </div>
  )
}
