'use client'

/**
 * 计划变更：锁定后改动的「原因」弹窗 + 变更记录抽屉（批准后写回）。
 *
 * 原因只允许 4 值（设备故障 / 物料未到 / 人员不足 / 验证占产），禁「其他」。
 */

import { useState } from 'react'
import { Button, Drawer, Form, Input, Modal, Select } from 'antd'
import { useQuery } from '@tanstack/react-query'
import type { components } from '@/types/generated/schema'
import { fetchPlanChanges } from '@/lib/api/client/production'
import { SHORTAGE_REASON, statusFilterOptions } from '@/lib/production/status-map'
import { formatDateTime } from '@/lib/production/plan-format'
import { approvePlanChange } from '@/actions/production'
import { usePermission } from '@/hooks/usePermission'
import { PERM } from '@/lib/permissions/codes'

export interface PlanChangeReasonModalProps {
  open: boolean
  count: number
  loading: boolean
  onCancel: () => void
  onSubmit: (reason: string, affectedBatches: string) => void
}

export function PlanChangeReasonModal({ open, count, loading, onCancel, onSubmit }: PlanChangeReasonModalProps) {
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
      width={520}
      okText="提交变更"
      cancelText="取消"
      destroyOnHidden
    >
      <div className="mb-3 text-[13px] text-[var(--text-secondary)]">
        计划已批准锁定，本次共 {count} 处改动将生成变更单，审批通过后写回。
      </div>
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
  onClose: () => void
  onChanged: () => void
}

export function PlanChangesDrawer({ open, planId, onClose, onChanged }: PlanChangesDrawerProps) {
  const { can } = usePermission()
  const [approvingId, setApprovingId] = useState<string | null>(null)
  const { data: changes = [], refetch } = useQuery({
    queryKey: ['plan-changes', planId],
    queryFn: () => fetchPlanChanges(planId),
    enabled: open,
  })

  const handleApprove = async (changeId: string) => {
    setApprovingId(changeId)
    try {
      const response = await approvePlanChange(changeId)
      if (response.code === 200) {
        await refetch()
        onChanged()
      }
    } finally {
      setApprovingId(null)
    }
  }

  return (
    <Drawer title="变更记录" width={620} open={open} onClose={onClose} destroyOnHidden>
      {changes.length === 0 ? (
        <div className="py-12 text-center text-[13px] text-[var(--text-secondary)]">暂无变更记录</div>
      ) : (
        <ul className="space-y-3">
          {changes.map((change: components['schemas']['PlanChangeResponse']) => (
            <li key={change.id} className="rounded-[8px] border border-[var(--border-default)] p-3 text-[13px]">
              <div className="flex items-center gap-2">
                <span className="font-mono text-[12px] text-[var(--text-secondary)]">{change.field}</span>
                <span className="ml-auto text-[12px] text-[var(--text-tertiary)]">
                  {formatDateTime(change.created_at)}
                </span>
              </div>
              <div className="mt-1">
                <span className="text-[var(--text-tertiary)]">{change.old_value ?? '空'}</span>
                <span className="mx-1">→</span>
                <span className="font-medium">{change.new_value ?? '空'}</span>
              </div>
              <div className="mt-1 text-[var(--text-secondary)]">
                原因：
                {(SHORTAGE_REASON as Record<string, { label: string }>)[change.reason ?? '']?.label ?? change.reason ?? '—'}
                ；影响批次：{change.affected_batches || '—'}
              </div>
              <div className="mt-1 flex items-center gap-2 text-[12px] text-[var(--text-tertiary)]">
                <span>提交人：{change.created_by_name || '—'}</span>
                {can(PERM.planChangesApprove) && (
                  <Button
                    size="small"
                    type="primary"
                    className="ml-auto"
                    loading={approvingId === change.id}
                    onClick={() => handleApprove(change.id)}
                  >
                    批准并写回
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Drawer>
  )
}
