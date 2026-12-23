'use client'

import { useEffect, useState } from 'react'
import { Col, DatePicker, Form, Input, InputNumber, Modal, Row } from 'antd'
import { useAppError } from '@/components/common/AppErrorProvider'
import { formatError } from '@/lib/errors'
import { createProductOutput, updateProductOutput } from '@/actions/product-output'
import type { ProductOutput, ProductOutputFormData } from '@/types/product-output'
import dayjs from 'dayjs'

interface Props {
  open: boolean
  editingRecord: ProductOutput | null
  productId: string
  workshop: string
  productName: string
  onCancel: () => void
  /** 创建/更新成功后由调用方关闭弹窗并刷新列表与汇总 */
  onSuccess: () => void
}

/** 新建/编辑产量记录弹窗（表单字段与校验规则与迁移前一致） */
export function ProductOutputRecordModal({
  open,
  editingRecord,
  productId,
  workshop,
  productName,
  onCancel,
  onSuccess,
}: Props) {
  const { message } = useAppError()
  const [form] = Form.useForm()
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open) return
    if (editingRecord) {
      form.setFieldsValue({
        ...editingRecord,
        production_date: dayjs(editingRecord.production_date),
        end_date: editingRecord.end_date ? dayjs(editingRecord.end_date) : undefined,
      })
    } else {
      form.resetFields()
      form.setFieldsValue({
        production_date: dayjs(),
        unit: 'kg',
      })
    }
  }, [open, editingRecord, form])

  const handleSubmit = async () => {
    try {
      const values = await form.validateFields()
      const data: ProductOutputFormData = {
        product_id: productId,
        workshop,
        product_name: productName,
        batch_no: values.batch_no,
        production_date: values.production_date.format('YYYY-MM-DD'),
        end_date: values.end_date?.format('YYYY-MM-DD') || undefined,
        weight: values.weight || 0,
        unit: values.unit || 'kg',
        notes: values.notes,
      }

      setSubmitting(true)
      const response = editingRecord
        ? await updateProductOutput(editingRecord.id, data)
        : await createProductOutput(data)

      if (response.code === 200) {
        message.success(editingRecord ? '更新成功' : '创建成功')
        onSuccess()
      } else {
        message.error(formatError({ message: response.message }, '操作失败'))
      }
    } catch (err) {
      // 表单校验失败：错误已在 Form.Item rules 中给出，这里只提示业务/接口错误
      const isFieldError = !!err && typeof err === 'object' && 'errorFields' in err
      if (!isFieldError) message.error(formatError(err, '操作失败'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal
      title={editingRecord ? '编辑产量记录' : '新建产量记录'}
      open={open}
      onOk={handleSubmit}
      onCancel={onCancel}
      confirmLoading={submitting}
    >
      <Form form={form} layout="vertical">
        <Form.Item
          name="batch_no"
          label="批号"
          rules={[{ required: true, message: '请输入批号' }]}
        >
          <Input placeholder="请输入批号" />
        </Form.Item>
        <Row gutter={16}>
          <Col span={12}>
            <Form.Item
              name="production_date"
              label="生产日期"
              rules={[{ required: true, message: '请选择生产日期' }]}
            >
              <DatePicker style={{ width: '100%' }} />
            </Form.Item>
          </Col>
          <Col span={12}>
            <Form.Item name="end_date" label="结束日期">
              <DatePicker style={{ width: '100%' }} />
            </Form.Item>
          </Col>
        </Row>
        <Row gutter={16}>
          <Col span={12}>
            <Form.Item name="weight" label="重量">
              <InputNumber min={0} style={{ width: '100%' }} placeholder="请输入重量" />
            </Form.Item>
          </Col>
          <Col span={12}>
            <Form.Item name="unit" label="单位">
              <Input placeholder="kg" />
            </Form.Item>
          </Col>
        </Row>
        <Form.Item name="notes" label="备注">
          <Input.TextArea rows={3} placeholder="请输入备注" />
        </Form.Item>
      </Form>
    </Modal>
  )
}