'use client'

import { useEffect, useState } from 'react'
import { Alert, Button, DatePicker, Drawer, Form, Input, InputNumber, Select, Space, Switch } from 'antd'
import { useAppError } from '@/components/common/AppErrorProvider'
import { ExportOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { confirmMonitoringRecordAction, updateMonitoringRecordAction } from '@/actions/environment'
import { getReportDocumentFileUrl } from '@/lib/api/client/environment'
import type { EnvMonitoringRecordItem, EnvMonitoringRecordUpdate } from '@/types/environment'
import { formatMissingFields } from './constants'

interface PdfReportReviewDrawerProps {
  open: boolean
  reportType: 'gas' | 'water'
  record: EnvMonitoringRecordItem | null
  canReview: boolean
  onClose: () => void
  onSaved: () => void
}

interface ReviewFormValues {
  outlet_name: string
  test_date: dayjs.Dayjs | null
  report_no?: string
  item_name: string
  raw_value: string
  numeric_value?: number | null
  is_below_detection?: boolean
  detection_limit?: number | null
  value_type?: 'measured' | 'converted' | 'rate'
  unit?: string
  remark?: string
}

export default function PdfReportReviewDrawer({
  open,
  reportType,
  record,
  canReview,
  onClose,
  onSaved,
}: PdfReportReviewDrawerProps) {
  const { message } = useAppError()
  const [form] = Form.useForm<ReviewFormValues>()
  const [saving, setSaving] = useState(false)
  const [confirming, setConfirming] = useState(false)

  useEffect(() => {
    if (!open || !record) return
    form.setFieldsValue({
      outlet_name: record.outlet_name,
      test_date: record.test_date ? dayjs(record.test_date) : null,
      report_no: record.report_no ?? '',
      item_name: record.item_name,
      raw_value: record.raw_value ?? '',
      numeric_value: record.numeric_value !== null && record.numeric_value !== undefined ? Number(record.numeric_value) : null,
      is_below_detection: Boolean(record.is_below_detection),
      detection_limit:
        record.detection_limit !== null && record.detection_limit !== undefined ? Number(record.detection_limit) : null,
      value_type: (record.value_type as 'measured' | 'converted' | 'rate') ?? 'measured',
      unit: record.unit ?? '',
      remark: record.remark ?? '',
    })
  }, [open, record, form])

  const buildPayload = (values: ReviewFormValues): EnvMonitoringRecordUpdate => ({
    outlet_name: values.outlet_name?.trim(),
    test_date: values.test_date ? values.test_date.format('YYYY-MM-DD') : null,
    report_no: values.report_no?.trim() || null,
    item_name: values.item_name?.trim(),
    raw_value: values.raw_value?.trim(),
    numeric_value: values.numeric_value !== undefined && values.numeric_value !== null ? values.numeric_value : null,
    is_below_detection: Boolean(values.is_below_detection),
    detection_limit:
      values.detection_limit !== undefined && values.detection_limit !== null ? values.detection_limit : null,
    value_type: values.value_type ?? 'measured',
    unit: values.unit?.trim() || null,
    remark: values.remark?.trim() || null,
  })

  const handleSave = async () => {
    if (!record) return
    const values = await form.validateFields()
    setSaving(true)
    try {
      await updateMonitoringRecordAction(reportType, record.id, buildPayload(values))
      message.success('已保存修改')
      onSaved()
    } catch (err) {
      message.error(err instanceof Error ? err.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  const handleSaveAndConfirm = async () => {
    if (!record) return
    const values = await form.validateFields()
    setConfirming(true)
    try {
      await updateMonitoringRecordAction(reportType, record.id, buildPayload(values))
      await confirmMonitoringRecordAction(reportType, record.id)
      message.success('已确认入台账')
      onSaved()
      onClose()
    } catch (err) {
      message.error(err instanceof Error ? err.message : '确认入账失败')
    } finally {
      setConfirming(false)
    }
  }

  const pdfUrl = record?.document_id ? getReportDocumentFileUrl(record.document_id) : null
  const missingText = formatMissingFields(record?.missing_fields)
  const isReadonly = !canReview || record?.status === 'voided'

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={record ? `核对检测结果 · ${record.outlet_name || '未识别排口'}` : '核对检测结果'}
      size="large"
      styles={{ wrapper: { width: 'min(1180px, 96vw)' } }}
      extra={
        !isReadonly && (
          <Space>
            <Button loading={saving} onClick={handleSave}>
              仅保存
            </Button>
            {record?.status === 'pending_review' && (
              <Button type="primary" loading={confirming} onClick={handleSaveAndConfirm}>
                保存并确认入台账
              </Button>
            )}
          </Space>
        )
      }
      destroyOnHidden
    >
      {missingText && record?.status === 'pending_review' && (
        <Alert
          type="warning"
          showIcon
          className="mb-4"
          message={`存在待补充字段：${missingText}。补齐后才允许确认入账。`}
        />
      )}
      {record?.status === 'voided' && (
        <Alert
          type="error"
          showIcon
          className="mb-4"
          message={`已作废（原因：${record.void_reason ?? '无'}，操作人：${record.voided_by_name ?? '-'}）`}
        />
      )}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-sm font-medium text-[var(--text-primary)]">
              报告原件：{record?.document_file_name ?? '无关联原件'}
            </span>
            {pdfUrl && (
              <a
                href={pdfUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-xs text-[var(--brand-primary)]"
              >
                新窗口打开 <ExportOutlined />
              </a>
            )}
          </div>
          {pdfUrl ? (
            <iframe
              title="检测报告原件预览"
              src={pdfUrl}
              className="h-[640px] w-full rounded-[var(--radius-panel)] border border-[var(--border-default)] bg-[var(--bg-surface)]"
            />
          ) : (
            <div className="flex h-[320px] items-center justify-center rounded-[var(--radius-panel)] border border-[var(--border-default)] bg-[var(--bg-muted)] text-sm text-[var(--text-secondary)]">
              暂无关联 PDF 原件
            </div>
          )}
        </div>
        <div className="lg:col-span-5">
          <Form form={form} layout="vertical" disabled={isReadonly}>
            <Form.Item name="outlet_name" label="排放口 / 监测点位" rules={[{ required: true, message: '必填' }]}>
              <Input placeholder="例如：DA001 合成一车间排气筒" />
            </Form.Item>
            <Form.Item name="test_date" label="检测日期" rules={[{ required: true, message: '请选择检测日期' }]}>
              <DatePicker className="w-full" />
            </Form.Item>
            <Form.Item name="report_no" label="报告编号">
              <Input placeholder="检测报告编号" />
            </Form.Item>
            <Form.Item name="item_name" label="检测项目" rules={[{ required: true, message: '必填' }]}>
              <Input placeholder="例如：非甲烷总烃" />
            </Form.Item>
            <Form.Item name="raw_value" label="原始结果文本" rules={[{ required: true, message: '必填' }]}>
              <Input placeholder="例如：12.5、<0.04、ND、未检出" />
            </Form.Item>
            <div className="grid grid-cols-2 gap-3">
              <Form.Item name="numeric_value" label="解析数值">
                <InputNumber className="w-full" placeholder="数字值" />
              </Form.Item>
              <Form.Item name="detection_limit" label="检出限数值">
                <InputNumber className="w-full" placeholder="如 0.04" />
              </Form.Item>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Form.Item name="is_below_detection" label="低于检出限/未检出" valuePropName="checked">
                <Switch />
              </Form.Item>
              <Form.Item name="value_type" label="数值口径">
                <Select
                  options={[
                    { label: '实测浓度', value: 'measured' },
                    { label: '折算浓度', value: 'converted' },
                    { label: '排放速率', value: 'rate' },
                  ]}
                />
              </Form.Item>
            </div>
            <Form.Item name="unit" label="单位">
              <Input placeholder={reportType === 'gas' ? 'mg/m³' : 'mg/L'} />
            </Form.Item>
            <Form.Item name="remark" label="备注">
              <Input.TextArea rows={2} placeholder="可填写核对说明" />
            </Form.Item>
          </Form>
        </div>
      </div>
    </Drawer>
  )
}
