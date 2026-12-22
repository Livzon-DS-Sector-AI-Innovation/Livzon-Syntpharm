'use client'

/**
 * 计划变更：锁定后改动的「原因」弹窗 + 变更记录抽屉（批准后写回）。
 *
 * 原因只允许 4 值（设备故障 / 物料未到 / 人员不足 / 验证占产），禁「其他」。
 */

import { useState } from 'react'
import { Alert, Button, Drawer, Empty, Form, Input, Modal, Select, Typography } from 'antd'
import { useQuery } from '@tanstack/react-query'
import type { components } from '@/types/generated/schema'
import { useAppError } from '@/components/common/AppErrorProvider'
import { fetchPlanChanges } from '@/lib/api/client/production'
import { formatError } from '@/lib/errors'
import { SHORTAGE_REASON, statusFilterOptions } from '@/lib/production/status-map'
import { formatDateTime, formatLineLabel, formatPlanChangeField } from '@/lib/production/plan-format'
import type { PlanMatrixChangeDetail } from '@/lib/production/plan-matrix'
import { approvePlanChange } from '@/actions/production'
import { usePermission } from '@/hooks/usePermission'
import { PERM } from '@/lib/permissions/codes'

type MatrixLine = components['schemas']['PlanMatrixLine']

export interface PlanChangeReasonModalProps {
  open: boolean
  count: number
  /** 本次将提交的变更明细（行名 + 日期 + 旧值 → 新值） */
  changes?: PlanMatrixChangeDetail[]
  loading: boolean
  onCancel: () => void
  onSubmit: (reason: string, affectedBatches: string) => void
}

export function PlanChangeReasonModal({
  open,
  count,
  changes = [],
  loading,
  onCancel,
  onSubmit,
}: PlanChangeReasonModalProps) {
  const [form] = Form.useForm()

  const handleOk = async () => {
    const values = await form.validateFields()
    onSubmit(values.reason, values.affected_batches)
  }

  return (
    <Modal
      title="提交变更申请"
      open={open}
      onOk={handleOk}
      onCancel={onCancel}
      confirmLoading={loading}
      width={560}
      okText={`提交变更（${count}）`}
      cancelText="取消"
      destroyOnHidden
    >
      <Alert
        type="info"
        showIcon
        className="mb-3"
        message={`计划已批准锁定，本次共 ${count} 处改动将生成变更单，审批通过后写回。`}
      />
      {changes.length > 0 && (
        <ul className="m-0 mb-4 max-h-56 list-none space-y-1 overflow-auto rounded-[var(--radius-panel)] bg-[var(--color-surface-soft)] p-2">
          {changes.map((change) => (
            <li key={change.key} className="flex items-center gap-2 text-[length:var(--fs-body)]">
              <span className="min-w-0 flex-1 truncate text-[var(--text-secondary)]">{change.lineLabel}</span>
              <span className="shrink-0 font-mono text-[length:var(--fs-caption)] text-[var(--text-tertiary)]">
                {change.date}
              </span>
              <span className="shrink-0 tabular-nums">
                <span className="text-[var(--text-tertiary)]">{change.oldValue ?? '空'}</span>
                <span className="mx-1">→</span>
                <span className="font-medium">{change.newValue ?? '空'}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      <Form form={form} layout="vertical">
        <Form.Item name="reason" label="变更原因" rules={[{ required: true, message: '请选择变更原因' }]}>
          <Select options={statusFilterOptions(SHORTAGE_REASON)} placeholder="选择原因" />
        </Form.Item>
        <Form.Item
          name="affected_batches"
          label="影响批次"
          rules={[{ required: true, message: '请填写影响批次' }]}
        >
          <Input placeholder="例：12-04 2 批 → 3 批" />
        </Form.Item>
      </Form>
    </Modal>
  )
}

export interface PlanChangesDrawerProps {
  open: boolean
  planId: string
  /** 矩阵行，用于把变更的 line_id 转成「车间 · 工序」 */
  lines?: MatrixLine[]
  onClose: () => void
  onChanged: () => void
}

export function PlanChangesDrawer({ open, planId, lines = [], onClose, onChanged }: PlanChangesDrawerProps) {
  const { can } = usePermission()
  const { message, modal } = useAppError()
  const [approvingId, setApprovingId] = useState<string | null>(null)
  const { data: changes = [], refetch } = useQuery({
    queryKey: ['plan-changes', planId],
    queryFn: () => fetchPlanChanges(planId),
    enabled: open,
  })

  const lineLabelOf = (lineId?: string | null): string | null => {
    if (!lineId) return null
    const line = lines.find((item) => item.line_id === lineId)
    return line ? formatLineLabel(line) : null
  }

  const handleApprove = (change: components['schemas']['PlanChangeResponse']) => {
    const lineLabel = lineLabelOf(change.line_id)
    const fieldLabel = formatPlanChangeField(change.field)
    modal.confirm({
      title: '确认写回变更？',
      content: `将把${lineLabel ? `「${lineLabel}」` : ''}「${fieldLabel}」由 ${change.old_value ?? '空'} 改为 ${change.new_value ?? '空'}。`,
      okText: '批准并写回',
      cancelText: '取消',
      onOk: async () => {
        setApprovingId(change.id)
        try {
          const response = await approvePlanChange(change.id)
          if (response.code === 200) {
            message.success('变更已写回')
            await refetch()
            onChanged()
          } else {
            message.error(formatError({ message: response.message }, '批准失败'))
          }
        } catch (error) {
          message.error(formatError(error, '批准失败'))
        } finally {
          setApprovingId(null)
        }
      },
    })
  }

  return (
    <Drawer title="变更记录" width={620} open={open} onClose={onClose} destroyOnHidden>
      {changes.length === 0 ? (
        <Empty description="暂无变更记录" image={Empty.PRESENTED_IMAGE_SIMPLE} />
      ) : (
        <ul className="m-0 list-none space-y-3 p-0">
          {changes.map((change: components['schemas']['PlanChangeResponse']) => {
            const lineLabel = lineLabelOf(change.line_id)
            const fieldLabel = formatPlanChangeField(change.field)
            return (
              <li key={change.id} className="rounded-[var(--radius-panel)] border border-[var(--color-hairline)] p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{fieldLabel}</span>
                  {lineLabel && (
                    <span className="text-[length:var(--fs-caption)] text-[var(--text-secondary)]">{lineLabel}</span>
                  )}
                  <Typography.Text type="secondary" className="ml-auto text-[length:var(--fs-caption)]">
                    {formatDateTime(change.created_at)}
                  </Typography.Text>
                </div>
                <div className="mt-1">
                  <Typography.Text type="secondary">{change.old_value ?? '空'}</Typography.Text>
                  <span className="mx-1">→</span>
                  <span className="font-medium">{change.new_value ?? '空'}</span>
                </div>
                <Typography.Paragraph type="secondary" className="mb-0 mt-1">
                  原因：
                  {(SHORTAGE_REASON as Record<string, { label: string }>)[change.reason ?? '']?.label ??
                    change.reason ??
                    '—'}
                  ；影响批次：{change.affected_batches || '—'}
                </Typography.Paragraph>
                <div className="mt-1 flex items-center gap-2">
                  <Typography.Text type="secondary" className="text-[length:var(--fs-caption)]">
                    提交人：{change.created_by_name || '—'}
                  </Typography.Text>
                  {can(PERM.planChangesApprove) && (
                    <Button
                      size="small"
                      type="primary"
                      className="ml-auto"
                      loading={approvingId === change.id}
                      onClick={() => handleApprove(change)}
                    >
                      批准并写回
                    </Button>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </Drawer>
  )
}
