'use client'

import { useAppError } from '@/components/common/AppErrorProvider'
import { formatError } from '@/lib/errors'
import { useState } from 'react'
import { AutoComplete, Form, Input, Modal, Select } from 'antd'
import { FieldHint } from '@/components/ui'
import { manageDeviation } from '@/actions/quality'
import type { DeviationLedgerDetail, DeviationManageUpdateInput } from '@/types/quality'
import { DEVIATION_LEVEL_OPTIONS, DEVIATION_REASON_CATEGORIES, DEVIATION_SOURCE_OPTIONS } from './constants'
import { deviationStatusMeta } from './status'

/** 管理编辑可选的目标状态：未结束状态（关闭走「提前关闭」、作废走批量作废、退回走审核退回） */
const MANAGE_TARGET_STATUSES = [
  'draft',
  'pending_ai_analysis',
  'pending_investigation',
  'pending_dept_head_review',
  'pending_cross_dept_head_review',
  'pending_qa_review',
  'pending_qa_head_review',
  'pending_production_head_review',
  'pending_quality_head_review',
  'pending_final_code',
] as const

const TERMINAL_STATUSES: string[] = ['closed', 'cancelled']

const REASON_CATEGORY_OPTIONS = DEVIATION_REASON_CATEGORIES.map((value) => ({ value, label: value }))

/** 列表行与详情共用：管理编辑所需的最小字段 */
export interface DeviationManageTarget {
  id: string
  status: string
  reason_category?: string | null
  deviation_level?: string | null
  source?: string | null
}

interface ManageFormValues {
  status?: string
  reason_category?: string
  deviation_level?: string
  source?: string
  reason: string
}

interface DeviationManageModalProps {
  open: boolean
  ledger: DeviationManageTarget | null
  onCancel: () => void
  onUpdated?: (ledger: DeviationLedgerDetail) => void
}

/** 管理编辑弹窗：模块负责人/代表或超管修改状态、原因分类、偏差分级与来源，原因必填。 */
export function DeviationManageModal({ open, ledger, onCancel, onUpdated }: DeviationManageModalProps) {
  const { message } = useAppError()
  const [form] = Form.useForm<ManageFormValues>()
  const [saving, setSaving] = useState(false)

  if (!ledger) {
    return null
  }
  const statusLocked = TERMINAL_STATUSES.includes(ledger.status)

  const handleSubmit = async () => {
    let values: ManageFormValues
    try {
      values = await form.validateFields()
    } catch {
      return
    }
    const reason = (values.reason ?? '').trim()
    if (reason.length < 4) {
      message.warning('请填写修改原因（不少于 4 个字）')
      return
    }
    const payload: DeviationManageUpdateInput = { reason }
    let changed = false
    if (!statusLocked && values.status && values.status !== ledger.status) {
      payload.status = values.status
      changed = true
    }
    const nextCategory = values.reason_category?.trim() || null
    if (nextCategory !== (ledger.reason_category || null)) {
      payload.reason_category = nextCategory
      changed = true
    }
    const nextLevel = values.deviation_level || null
    if (nextLevel !== (ledger.deviation_level || null)) {
      payload.deviation_level = nextLevel
      changed = true
    }
    const nextSource = values.source || null
    if (nextSource !== (ledger.source || null)) {
      payload.source = nextSource
      changed = true
    }
    if (!changed) {
      message.warning('未修改任何字段')
      return
    }
    setSaving(true)
    const result = await manageDeviation(ledger.id, payload)
    setSaving(false)
    if (result.code === 200 && result.data) {
      message.success('管理编辑已保存')
      form.resetFields()
      onUpdated?.(result.data)
      onCancel()
    } else {
      message.error(formatError(result))
    }
  }

  return (
    <Modal
      open={open}
      title="管理编辑"
      okText="保存"
      cancelText="取消"
      okButtonProps={{ loading: saving }}
      onOk={handleSubmit}
      onCancel={() => {
        if (!saving) onCancel()
      }}
      destroyOnHidden
    >
      <FieldHint className="mb-3">
        仅模块负责人/模块代表与超级管理员可用；每次修改会追加一条「管理调整」审核意见并记入审计日志，不触发流转通知。
      </FieldHint>
      <Form<ManageFormValues>
        form={form}
        layout="vertical"
        initialValues={{
          status: statusLocked ? undefined : ledger.status,
          reason_category: ledger.reason_category ?? undefined,
          deviation_level: ledger.deviation_level ?? undefined,
          source: ledger.source ?? undefined,
          reason: '',
        }}
      >
        <Form.Item
          name="status"
          label="状态"
          extra={
            statusLocked
              ? '已关闭 / 已取消的记录不能改状态，仅可修正类别、级别与来源'
              : '仅未结束状态间可改；关闭请用「提前关闭」，作废请用批量作废'
          }
        >
          <Select
            placeholder="选择状态"
            disabled={statusLocked}
            options={MANAGE_TARGET_STATUSES.map((value) => ({
              value,
              label: deviationStatusMeta(value).label,
            }))}
          />
        </Form.Item>
        <Form.Item name="reason_category" label="原因分类">
          <AutoComplete
            allowClear
            placeholder="选择或输入原因分类"
            options={REASON_CATEGORY_OPTIONS}
            filterOption={(input, option) => String(option?.value ?? '').includes(input)}
          />
        </Form.Item>
        <Form.Item name="deviation_level" label="偏差分级">
          <Select
            allowClear
            placeholder="选择偏差分级"
            options={DEVIATION_LEVEL_OPTIONS.map((item) => ({ value: item.value, label: item.label }))}
          />
        </Form.Item>
        <Form.Item name="source" label="偏差来源">
          <Select
            allowClear
            placeholder="选择偏差来源"
            options={DEVIATION_SOURCE_OPTIONS.map((value) => ({ value, label: value }))}
          />
        </Form.Item>
        <Form.Item
          name="reason"
          label="修改原因"
          rules={[
            { required: true, message: '请填写修改原因' },
            { min: 4, message: '修改原因不少于 4 个字' },
            { max: 200, message: '修改原因不超过 200 个字' },
          ]}
        >
          <Input.TextArea
            rows={3}
            maxLength={200}
            showCount
            placeholder="例：原因分类录入有误，按实际调查结果修正"
          />
        </Form.Item>
      </Form>
    </Modal>
  )
}
