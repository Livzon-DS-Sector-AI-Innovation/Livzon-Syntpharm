'use client'

import { useMemo, useState, useTransition } from 'react'
import { Alert, Button, Col, DatePicker, Form, Input, InputNumber, Row, Space, Tag, Typography } from 'antd'
import dayjs from 'dayjs'

import { confirmSupplierReport, writeSupplierReportToExcel } from '@/actions/warehouse'
import { usePermission } from '@/hooks/usePermission'
import { PERM } from '@/lib/permissions/codes'
import type { SupplierReportConfirmPayload, SupplierReportExtraction } from '@/types/warehouse'

const { Text } = Typography

interface ReportReviewPanelProps {
  report: SupplierReportExtraction | null
  onSaved: () => void
}

interface ReviewFormValues {
  material_name?: string
  material_code?: string
  supplier_name?: string
  supplier_batch_no?: string
  spec?: string
  quantity?: number | null
  unit?: string
  production_date?: dayjs.Dayjs | null
  expiry_date?: dayjs.Dayjs | null
}

const STATUS_LABELS: Record<string, { color: string; label: string }> = {
  pending: { color: 'default', label: '待识别' },
  processing: { color: 'processing', label: '识别中' },
  extracted: { color: 'warning', label: '待校对' },
  confirmed: { color: 'blue', label: '已校对' },
  written_to_excel: { color: 'success', label: '已写请验表' },
  failed: { color: 'error', label: '识别失败' },
}

function toFormValues(report: SupplierReportExtraction | null): ReviewFormValues {
  const data = (report?.confirmed_data ?? report?.extracted_data ?? {}) as Record<string, unknown>
  const asText = (value: unknown) => (typeof value === 'string' ? value : undefined)
  return {
    material_name: asText(data.material_name),
    material_code: asText(data.material_code),
    supplier_name: asText(data.supplier_name),
    supplier_batch_no: asText(data.supplier_batch_no),
    spec: asText(data.spec),
    quantity: typeof data.quantity === 'number' ? data.quantity : null,
    unit: asText(data.unit),
    production_date: typeof data.production_date === 'string' ? dayjs(data.production_date) : null,
    expiry_date: typeof data.expiry_date === 'string' ? dayjs(data.expiry_date) : null,
  }
}

export function ReportReviewPanel({ report, onSaved }: ReportReviewPanelProps) {
  const [form] = Form.useForm<ReviewFormValues>()
  const { can, loading } = usePermission()
  const [pending, startTransition] = useTransition()
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null)

  const initialValues = useMemo(() => toFormValues(report), [report])
  const statusMeta = report ? (STATUS_LABELS[report.status] ?? { color: 'default', label: report.status }) : null
  const confidence = Number((report?.extracted_data as Record<string, unknown> | null)?.confidence ?? 0)
  const canUpdate = can(PERM.warehouseReportExtractUpdate)
  const canWrite = can(PERM.warehouseReportExtractSubmit)

  if (!report) {
    return (
      <div className="flex h-full min-h-[280px] items-center justify-center rounded-xl border border-dashed border-[var(--color-hairline)] bg-[var(--color-surface)] text-[13px] text-[var(--color-steel)]">
        选择左侧一份报告单查看识别结果与校对表单
      </div>
    )
  }

  const buildPayload = (values: ReviewFormValues): SupplierReportConfirmPayload => ({
    material_name: values.material_name || null,
    material_code: values.material_code || null,
    supplier_name: values.supplier_name || null,
    supplier_batch_no: values.supplier_batch_no || null,
    spec: values.spec || null,
    quantity: values.quantity ?? null,
    unit: values.unit || null,
    production_date: values.production_date ? values.production_date.format('YYYY-MM-DD') : null,
    expiry_date: values.expiry_date ? values.expiry_date.format('YYYY-MM-DD') : null,
    confidence,
  })

  const onSave = () => {
    setFeedback(null)
    startTransition(async () => {
      const values = await form.validateFields()
      const response = await confirmSupplierReport(report.id, buildPayload(values))
      if (response.code >= 400) {
        setFeedback({ type: 'error', text: response.message || '保存失败' })
        return
      }
      setFeedback({ type: 'success', text: '校对结果已保存' })
      onSaved()
    })
  }

  const onWriteExcel = () => {
    setFeedback(null)
    startTransition(async () => {
      const response = await writeSupplierReportToExcel(report.id)
      if (response.code >= 400) {
        setFeedback({ type: 'error', text: response.message || '写入请验表失败' })
        return
      }
      const row = response.data?.row_number
      setFeedback({ type: 'success', text: `已写入请验表第 ${row ?? '—'} 行，原有前置列未改动` })
      onSaved()
    })
  }

  const fileUrl = `/api/v1/warehouse/inbound/reports/${report.id}/file`
  const isPdf = (report.file_mime_type ?? '').includes('pdf')

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
      <div className="min-h-[420px] rounded-xl border border-[var(--color-hairline)] bg-[var(--color-surface)] p-3">
        <div className="mb-2 flex items-center justify-between">
          <Text className="text-[13px]" ellipsis>
            {report.file_name}
          </Text>
          <a href={fileUrl} target="_blank" rel="noreferrer" className="text-[12px] text-[var(--color-primary)]">
            下载原件
          </a>
        </div>
        {isPdf ? (
          <iframe title="报告单预览" src={fileUrl} className="h-[480px] w-full rounded-lg bg-white" />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={fileUrl} alt="报告单原件" className="max-h-[480px] w-full rounded-lg bg-white object-contain" />
        )}
      </div>

      <div className="rounded-xl border border-[var(--color-hairline)] bg-white p-4">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <Text strong className="text-[15px]">
            识别与校对
          </Text>
          {statusMeta ? <Tag color={statusMeta.color}>{statusMeta.label}</Tag> : null}
          {confidence > 0 ? <Tag color={confidence >= 0.85 ? 'green' : 'orange'}>置信度 {(confidence * 100).toFixed(0)}%</Tag> : null}
          {report.excel_row_ref ? <Tag>请验表第 {report.excel_row_ref} 行</Tag> : null}
        </div>

        {report.error_message ? (
          <Alert className="mb-3" type="error" showIcon message={report.error_message} />
        ) : null}
        {feedback ? <Alert className="mb-3" type={feedback.type} showIcon message={feedback.text} /> : null}
        {report.status === 'pending' || report.status === 'processing' ? (
          <Alert className="mb-3" type="info" showIcon message="识别进行中，稍后自动刷新结果" />
        ) : null}

        <Form form={form} layout="vertical" initialValues={initialValues} key={report.id}>
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item name="material_name" label="品名">
                <Input placeholder="例如 二氯甲烷" />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="material_code" label="物料编码">
                <Input placeholder="可留空" />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="supplier_name" label="供应商">
                <Input placeholder="例如 华北制药" />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="supplier_batch_no" label="供应商批号">
                <Input placeholder="报告单批号" />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="spec" label="规格">
                <Input placeholder="例如 25kg/桶" />
              </Form.Item>
            </Col>
            <Col span={6}>
              <Form.Item name="quantity" label="数量">
                <InputNumber className="w-full" min={0} placeholder="0" />
              </Form.Item>
            </Col>
            <Col span={6}>
              <Form.Item name="unit" label="单位">
                <Input placeholder="kg" />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="production_date" label="生产日期">
                <DatePicker className="w-full" />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="expiry_date" label="有效期至">
                <DatePicker className="w-full" />
              </Form.Item>
            </Col>
          </Row>

          <Space wrap>
            {!loading && canUpdate ? (
              <Button type="primary" loading={pending} onClick={onSave}>
                保存校对
              </Button>
            ) : null}
            {!loading && canWrite ? (
              <Button loading={pending} onClick={onWriteExcel} disabled={report.status === 'pending' || report.status === 'processing'}>
                写入请验表
              </Button>
            ) : null}
            <Text className="text-[12px] text-[var(--color-steel)]">
              写入只填映射列，前置列与公式列保留原样；文件被占用时会提示关闭后重试
            </Text>
          </Space>
        </Form>
      </div>
    </div>
  )
}