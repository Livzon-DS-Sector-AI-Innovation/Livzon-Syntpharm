'use client'

/** 占产事件弹窗（4 类事件，支持长周期跨月；区间内不得有批数由后端拦截）。 */

import { useEffect, useState } from 'react'
import { DatePicker, Form, Input, Modal, Select } from 'antd'
import dayjs from 'dayjs'
import type { components } from '@/types/generated/schema'
import { PLAN_EVENT_TYPE, statusFilterOptions } from '@/lib/production/status-map'
import { createPlanEvent, deletePlanEvent, updatePlanEvent } from '@/actions/production'

type PlanSchemas = components['schemas']
type MatrixEvent = PlanSchemas['PlanEventResponse']

export interface PlanEventModalProps {
  open: boolean
  lineId: string | null
  lineLabel: string
  event: MatrixEvent | null
  editable: boolean
  onCancel: () => void
  onSaved: () => void
}

export function PlanEventModal({ open, lineId, lineLabel, event, editable, onCancel, onSaved }: PlanEventModalProps) {
  const [form] = Form.useForm()
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    form.resetFields()
    if (event) {
      form.setFieldsValue({
        event_type: event.event_type,
        start_date: dayjs(event.start_date),
        end_date: dayjs(event.end_date),
        note: event.note ?? '',
      })
    } else {
      form.setFieldsValue({ event_type: 'cleaning' })
    }
  }, [open, event, form])

  const handleOk = async () => {
    if (!lineId) return
    const values = await form.validateFields()
    setSaving(true)
    try {
      const payload = {
        event_type: values.event_type,
        start_date: values.start_date.format('YYYY-MM-DD'),
        end_date: values.end_date.format('YYYY-MM-DD'),
        note: values.note || null,
      }
      const response = event
        ? await updatePlanEvent(event.id, payload)
        : await createPlanEvent(lineId, payload)
      if (response.code === 200) onSaved()
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!event) return
    setSaving(true)
    try {
      const response = await deletePlanEvent(event.id)
      if (response.code === 200) onSaved()
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      title={`${event ? '编辑' : '新增'}占产事件 · ${lineLabel}`}
      open={open}
      onOk={handleOk}
      onCancel={onCancel}
      confirmLoading={saving}
      width={520}
      okText="保存"
      cancelText="取消"
      destroyOnHidden
      footer={(_, { OkBtn, CancelBtn }) => (
        <div className="flex justify-between">
          <div>
            {event && editable && (
              <button type="button" className="text-[13px] text-[var(--sem-danger)]" onClick={handleDelete}>
                删除事件
              </button>
            )}
          </div>
          <div className="flex gap-2">
            <CancelBtn />
            <OkBtn />
          </div>
        </div>
      )}
    >
      <Form form={form} layout="vertical" disabled={!editable}>
        <Form.Item name="event_type" label="事件类型" rules={[{ required: true }]}>
          <Select options={statusFilterOptions(PLAN_EVENT_TYPE)} />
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
          <Input.TextArea rows={2} placeholder="例：验证 25 天" />
        </Form.Item>
      </Form>
    </Modal>
  )
}
