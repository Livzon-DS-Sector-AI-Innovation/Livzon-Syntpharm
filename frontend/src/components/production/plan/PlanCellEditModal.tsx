'use client'

/** 日历格编辑弹窗：双击日期格后，可选择「填批数」或「填占产事件」。 */

import { useState } from 'react'
import { DatePicker, Form, Input, InputNumber, Modal, Segmented } from 'antd'
import dayjs from 'dayjs'
import { useAppError } from '@/components/common/AppErrorProvider'
import { formatError } from '@/lib/errors'
import { createPlanEvent } from '@/actions/production'

type CellEditMode = 'batch' | 'event'

export interface PlanCellEditModalProps {
  open: boolean
  lineId: string | null
  lineLabel: string
  date: string | null
  batchCount: number | null
  editable: boolean
  onCancel: () => void
  onSaveBatch: (lineId: string, date: string, value: number | null) => void | Promise<void>
  onEventSaved: (lineId: string, startDate: string, endDate: string) => void | Promise<void>
}

export function PlanCellEditModal({
  open,
  lineId,
  lineLabel,
  date,
  batchCount,
  editable,
  onCancel,
  onSaveBatch,
  onEventSaved,
}: PlanCellEditModalProps) {
  const [form] = Form.useForm()
  const { message } = useAppError()
  const [mode, setMode] = useState<CellEditMode>('batch')
  const [batchValue, setBatchValue] = useState<number | null>(batchCount)
  const [saving, setSaving] = useState(false)

  const handleOk = async () => {
    if (!lineId || !date || saving) return
    if (mode === 'batch') {
      const normalized = batchValue === null || batchValue <= 0 ? null : Math.trunc(batchValue)
      setSaving(true)
      try {
        await onSaveBatch(lineId, date, normalized)
      } finally {
        setSaving(false)
      }
      return
    }
    const values = await form.validateFields()
    setSaving(true)
    try {
      const startDate = values.start_date.format('YYYY-MM-DD')
      const endDate = values.end_date.format('YYYY-MM-DD')
      const response = await createPlanEvent(lineId, {
        event_type: values.event_type,
        start_date: startDate,
        end_date: endDate,
        note: values.note || null,
      })
      if (response.code === 200) {
        await onEventSaved(lineId, startDate, endDate)
      } else {
        message.error(response.message || '保存失败')
      }
    } catch (error) {
      message.error(formatError(error, '保存失败'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      title={`编辑 ${date ?? ''}${lineLabel ? ` · ${lineLabel}` : ''}`}
      open={open}
      onOk={handleOk}
      onCancel={onCancel}
      confirmLoading={saving}
      width={520}
      okText="保存"
      cancelText="取消"
      destroyOnHidden
    >
      <Form
        form={form}
        layout="vertical"
        disabled={!editable}
        initialValues={{
          event_type: '',
          start_date: date ? dayjs(date) : undefined,
          end_date: date ? dayjs(date) : undefined,
          note: '',
        }}
      >
        <Form.Item label="编辑内容">
          <Segmented<CellEditMode>
            block
            value={mode}
            onChange={(value) => setMode(value)}
            options={[
              { label: '填批数', value: 'batch' },
              { label: '填占产事件', value: 'event' },
            ]}
          />
        </Form.Item>
        {mode === 'batch' ? (
          <Form.Item label="批数">
            <InputNumber
              autoFocus
              min={0}
              precision={0}
              step={1}
              style={{ width: '100%' }}
              placeholder="留空表示清空"
              value={batchValue}
              onChange={(next) => setBatchValue(next === null ? null : Number(next))}
            />
          </Form.Item>
        ) : (
          <>
            <Form.Item
              name="event_type"
              label="占产事件"
              rules={[
                { required: true, whitespace: true, message: '请输入占产事件' },
                { max: 32, message: '最多 32 个字符' },
              ]}
            >
              <Input maxLength={32} placeholder="请输入占产事件，如：清场换批、设备检修" />
            </Form.Item>
            <div className="grid grid-cols-2 gap-4">
              <Form.Item name="start_date" label="开始日期" rules={[{ required: true, message: '请选择开始日期' }]}>
                <DatePicker style={{ width: '100%' }} format="YYYY-MM-DD" />
              </Form.Item>
              <Form.Item
                name="end_date"
                label="结束日期"
                rules={[
                  { required: true, message: '请选择结束日期' },
                  ({ getFieldValue }) => ({
                    validator(_, value) {
                      const start = getFieldValue('start_date')
                      if (!value || !start || !value.isBefore(start)) return Promise.resolve()
                      return Promise.reject(new Error('结束日期不能早于开始日期'))
                    },
                  }),
                ]}
              >
                <DatePicker style={{ width: '100%' }} format="YYYY-MM-DD" />
              </Form.Item>
            </div>
            <Form.Item name="note" label="备注">
              <Input.TextArea rows={2} placeholder="可选" />
            </Form.Item>
          </>
        )}
      </Form>
    </Modal>
  )
}
