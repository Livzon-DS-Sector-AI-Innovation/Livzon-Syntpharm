'use client'

import { useState } from 'react'
import { Form, Input, Modal } from 'antd'

interface VoidRecordModalProps {
  open: boolean
  title?: string
  description?: string
  onCancel: () => void
  onConfirm: (reason: string) => Promise<void>
}

interface VoidFormValues {
  void_reason: string
}

/**
 * 统一作废确认弹窗（禁止物理删除，作废必须填写原因）。
 */
export default function VoidRecordModal({
  open,
  title = '作废记录',
  description = '作废后记录仍保留用于审计追溯，且不再计入统计与去重。',
  onCancel,
  onConfirm,
}: VoidRecordModalProps) {
  const [form] = Form.useForm<VoidFormValues>()
  const [submitting, setSubmitting] = useState(false)

  const handleOk = async () => {
    const values = await form.validateFields()
    setSubmitting(true)
    try {
      await onConfirm(values.void_reason.trim())
      form.resetFields()
    } finally {
      setSubmitting(false)
    }
  }

  const handleCancel = () => {
    form.resetFields()
    onCancel()
  }

  return (
    <Modal
      open={open}
      title={title}
      okText="确认作废"
      okButtonProps={{ danger: true, loading: submitting }}
      cancelText="取消"
      onOk={handleOk}
      onCancel={handleCancel}
      destroyOnHidden
    >
      <p className="mb-3 text-sm text-[var(--text-secondary)]">{description}</p>
      <Form form={form} layout="vertical">
        <Form.Item
          name="void_reason"
          label="作废原因"
          rules={[
            { required: true, message: '请填写作废原因' },
            { whitespace: true, message: '作废原因不能为空白' },
            { max: 500, message: '作废原因不超过 500 字' },
          ]}
        >
          <Input.TextArea rows={3} placeholder="请说明作废原因（必填）" maxLength={500} showCount />
        </Form.Item>
      </Form>
    </Modal>
  )
}
