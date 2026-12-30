'use client'

import { useState } from 'react'
import { Button, DatePicker, Form, Input, Modal, Space } from 'antd'
import dayjs, { type Dayjs } from 'dayjs'
import { scheduleQcEquipmentCalibrationAction } from '@/actions/qc-equipment'
import { useAppError } from '@/components/common/AppErrorProvider'
import { ErrorAlert } from '@/components/common/ErrorAlert'
import { useIsMobile } from '@/hooks/useMediaQuery'

interface ScheduleCalibrationModalProps {
  open: boolean
  equipmentId: string | null
  equipmentCode: string
  equipmentName: string
  calType: 'external' | 'internal'
  onClose: () => void
  onSuccess: () => void
}

export function ScheduleCalibrationModal({
  open,
  equipmentId,
  equipmentCode,
  equipmentName,
  calType,
  onClose,
  onSuccess,
}: ScheduleCalibrationModalProps) {
  const { message } = useAppError()
  const isMobile = useIsMobile()
  const [form] = Form.useForm()
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<unknown>(null)

  const handleFinish = async (values: { planned_date: Dayjs; note?: string }) => {
    if (!equipmentId) return
    setSubmitting(true)
    setError(null)
    try {
      await scheduleQcEquipmentCalibrationAction(equipmentId, {
        cal_type: calType,
        planned_date: values.planned_date.format('YYYY-MM-DD'),
        note: values.note?.trim() || null,
      })
      message.success('已标记安排校准，计划日期前将暂停自动催办')
      form.resetFields()
      onSuccess()
    } catch (err) {
      setError(err)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal
      open={open}
      title={`标记已安排${calType === 'external' ? '外部' : '内部'}校准`}
      width={isMobile ? 'calc(100vw - 32px)' : undefined}
      onCancel={onClose}
      footer={null}
      destroyOnHidden
    >
      <div className="mb-3 text-sm">
        设备：<strong>{equipmentCode}</strong>（{equipmentName}）
      </div>
      {error ? <ErrorAlert error={error} className="mb-3" /> : null}
      <Form form={form} layout="vertical" onFinish={handleFinish}>
        <Form.Item
          name="planned_date"
          label="计划校准日期"
          rules={[{ required: true, message: '请选择计划校准日期' }]}
        >
          <DatePicker
            className="w-full"
            disabledDate={(current) => Boolean(current && current.isBefore(dayjs().startOf('day')))}
          />
        </Form.Item>
        <Form.Item name="note" label="安排备注">
          <Input.TextArea rows={2} placeholder="选填：如已预约计量机构上门或送检单号" maxLength={500} />
        </Form.Item>
        <div className="flex justify-end">
          <Space>
            <Button onClick={onClose}>取消</Button>
            <Button type="primary" htmlType="submit" loading={submitting}>
              确认标记
            </Button>
          </Space>
        </div>
      </Form>
    </Modal>
  )
}
