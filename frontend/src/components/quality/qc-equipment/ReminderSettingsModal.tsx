'use client'

import { useState } from 'react'
import { Button, Col, Form, Input, InputNumber, Modal, Row, Select, Space, Switch } from 'antd'
import { updateQcEquipmentSettingsAction } from '@/actions/qc-equipment'
import { useAppError } from '@/components/common/AppErrorProvider'
import { ErrorAlert } from '@/components/common/ErrorAlert'
import { useIsMobile } from '@/hooks/useMediaQuery'
import type { QcEquipmentSettingsPayload, QcEquipmentSettingsUpdateInput } from '@/types/qc-equipment'
import { OVERDUE_REPEAT_FREQ_OPTIONS, REMIND_DAYS_OPTIONS } from './columnDefs'

interface ReminderSettingsModalProps {
  open: boolean
  initialSettings: QcEquipmentSettingsPayload | null
  onClose: () => void
  onSaved: () => void
}

function ReminderSettingsFormBody({
  initialSettings,
  onClose,
  onSaved,
}: {
  initialSettings: QcEquipmentSettingsPayload | null
  onClose: () => void
  onSaved: () => void
}) {
  const { message } = useAppError()
  const [form] = Form.useForm<QcEquipmentSettingsUpdateInput>()
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<unknown>(null)

  const defaults: QcEquipmentSettingsUpdateInput = {
    ext_remind_days: initialSettings?.ext_remind_days ?? 30,
    ext_physical_remind_days: initialSettings?.ext_physical_remind_days ?? 60,
    int_remind_days: initialSettings?.int_remind_days ?? 30,
    reminder_enabled: initialSettings?.reminder_enabled ?? true,
    daily_remind_time: initialSettings?.daily_remind_time ?? '09:00',
    overdue_repeat_freq: initialSettings?.overdue_repeat_freq ?? 'weekly_mon',
    cycle_deviation_warn_days: initialSettings?.cycle_deviation_warn_days ?? 15,
  }

  const handleFinish = async (values: QcEquipmentSettingsUpdateInput) => {
    setSubmitting(true)
    setError(null)
    try {
      await updateQcEquipmentSettingsAction(values)
      message.success('提醒规则配置已保存并记入审计日志')
      onSaved()
    } catch (err) {
      setError(err)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Form form={form} layout="vertical" initialValues={defaults} onFinish={handleFinish}>
      {error ? <ErrorAlert error={error} className="mb-3" /> : null}

      <Row gutter={16}>
        <Col xs={24} md={8}>
          <Form.Item
            name="ext_remind_days"
            label="常规外校提前提醒"
            rules={[{ required: true, message: '请选择天数' }]}
          >
            <Select options={[...REMIND_DAYS_OPTIONS]} />
          </Form.Item>
        </Col>
        <Col xs={24} md={8}>
          <Form.Item
            name="ext_physical_remind_days"
            label="实物送外提前提醒"
            rules={[{ required: true, message: '请选择天数' }]}
          >
            <Select options={[...REMIND_DAYS_OPTIONS]} />
          </Form.Item>
        </Col>
        <Col xs={24} md={8}>
          <Form.Item
            name="int_remind_days"
            label="内部校准提前提醒"
            rules={[{ required: true, message: '请选择天数' }]}
          >
            <Select options={[...REMIND_DAYS_OPTIONS]} />
          </Form.Item>
        </Col>
      </Row>

      <Row gutter={16}>
        <Col xs={24} md={8}>
          <Form.Item name="reminder_enabled" label="启用每日自动提醒" valuePropName="checked">
            <Switch checkedChildren="开启" unCheckedChildren="关闭" />
          </Form.Item>
        </Col>
        <Col xs={24} md={8}>
          <Form.Item
            name="daily_remind_time"
            label="每日定时推送时间 (HH:MM)"
            rules={[
              { required: true, message: '请输入时间' },
              { pattern: /^([01]\d|2[0-3]):[0-5]\d$/, message: '格式须为 HH:MM（如 09:00）' },
            ]}
          >
            <Input placeholder="09:00" maxLength={5} />
          </Form.Item>
        </Col>
        <Col xs={24} md={8}>
          <Form.Item
            name="overdue_repeat_freq"
            label="超期未闭环复催频次"
            rules={[{ required: true, message: '请选择复催频次' }]}
          >
            <Select options={[...OVERDUE_REPEAT_FREQ_OPTIONS]} />
          </Form.Item>
        </Col>
      </Row>

      <Row gutter={16}>
        <Col xs={24} md={12}>
          <Form.Item
            name="cycle_deviation_warn_days"
            label="周期推算偏差提示阈值（天）"
            rules={[{ required: true, message: '请输入阈值天数' }]}
          >
            <InputNumber min={1} max={90} className="w-full" />
          </Form.Item>
        </Col>
      </Row>

      <div className="flex justify-end pt-2">
        <Space>
          <Button onClick={onClose}>取消</Button>
          <Button type="primary" htmlType="submit" loading={submitting}>
            保存配置
          </Button>
        </Space>
      </div>
    </Form>
  )
}

export function ReminderSettingsModal({
  open,
  initialSettings,
  onClose,
  onSaved,
}: ReminderSettingsModalProps) {
  const isMobile = useIsMobile()

  return (
    <Modal
      open={open}
      title="QC 设备校准提醒规则配置"
      width={isMobile ? 'calc(100vw - 32px)' : 680}
      footer={null}
      onCancel={onClose}
      destroyOnHidden
    >
      {open ? (
        <ReminderSettingsFormBody
          key={JSON.stringify(initialSettings ?? {})}
          initialSettings={initialSettings}
          onClose={onClose}
          onSaved={onSaved}
        />
      ) : null}
    </Modal>
  )
}
