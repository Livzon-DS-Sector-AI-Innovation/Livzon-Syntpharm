'use client'

/** 占产事件弹窗（事件名为自由文本，支持长周期跨月；区间内不得有批数由后端拦截）。 */

import { useEffect, useState } from 'react'
import { Button, DatePicker, Form, Input, Modal } from 'antd'
import dayjs from 'dayjs'
import type { components } from '@/types/generated/schema'
import { useAppError } from '@/components/common/AppErrorProvider'
import { formatError } from '@/lib/errors'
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
  const { message, modal } = useAppError()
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
      form.setFieldsValue({ event_type: '' })
    }
  }, [open, event, form])

  const handleOk = async () => {
    if (!lineId || saving) return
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
      if (response.code === 200) {
        onSaved()
      } else {
        message.error(response.message || '保存失败')
      }
    } catch (error) {
      message.error(formatError(error, '保存失败'))
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = () => {
    if (!event || saving) return
    const target = event
    modal.confirm({
      title: '确认删除占产事件？',
      content: '删除后该区间将恢复为可排产状态。',
      okText: '删除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        setSaving(true)
        try {
          const response = await deletePlanEvent(target.id)
          if (response.code === 200) {
            onSaved()
          } else {
            message.error(response.message || '删除失败')
          }
        } catch (error) {
          message.error(formatError(error, '删除失败'))
        } finally {
          setSaving(false)
        }
      },
    })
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
              <Button type="link" danger onClick={handleDelete}>
                删除事件
              </Button>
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
          <Input.TextArea rows={2} placeholder="例：验证 25 天" />
        </Form.Item>
      </Form>
    </Modal>
  )
}
