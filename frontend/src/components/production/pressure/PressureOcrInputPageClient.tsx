'use client'
import { UserLabel } from '@/components/common/UserAvatar'

import { useState } from 'react'
import { Button, Input, InputNumber, Space, Spin, Steps, Upload } from 'antd'
import { CameraOutlined, SendOutlined } from '@ant-design/icons'
import {
  DataTable,
  PageContainer,
  PageHeader,
  SectionCard,
  type DataTableColumn,
} from '@/components/ui'
import { useAppError } from '@/components/common/AppErrorProvider'
import { formatError } from '@/lib/errors'
import { createOcrTask, submitOcrTaskResult } from '@/actions/pressure'
import type { OcrResultRecord } from '@/types/pressure'

export function PressureOcrInputPageClient() {
  const { message } = useAppError()
  const [currentStep, setCurrentStep] = useState(0)
  const [uploading, setUploading] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [taskId, setTaskId] = useState<string | null>(null)
  const [_imageUrl, setImageUrl] = useState('')
  const [_records, setRecords] = useState<OcrResultRecord[]>([])
  const [editableRecords, setEditableRecords] = useState<OcrResultRecord[]>([])

  const handleUpload = async (file: File) => {
    setUploading(true)
    try {
      // 简化处理：将图片转为 base64 URL（实际应上传到文件服务）
      const reader = new FileReader()
      reader.onload = async () => {
        const url = reader.result as string
        setImageUrl(url)

        const res = await createOcrTask({ image_url: url })
        if (res.code === 200 && res.data) {
          setTaskId(res.data.id)
          if (res.data.result?.records) {
            setRecords(res.data.result.records)
            setEditableRecords([...res.data.result.records])
          }
          setCurrentStep(1)
          message.success('OCR 识别完成，请核对结果')
        } else {
          message.error(formatError({ message: res.message }, '识别失败'))
        }
        setUploading(false)
      }
      reader.readAsDataURL(file)
    } catch {
      message.error('上传失败')
      setUploading(false)
    }
    return false // prevent default upload
  }

  const handleSubmit = async () => {
    if (!taskId) return
    setSubmitting(true)
    try {
      const res = await submitOcrTaskResult(taskId, {
        records: editableRecords.map((r) => ({
          record_time: r.record_time,
          point_id: r.point_id,
          pressure_value: r.pressure_value,
          area: '其他',
          time_slot: r.time_slot,
        })),
      })
      if (res.code === 200) {
        message.success(`成功提交 ${res.data?.success_count || 0} 条记录`)
        setCurrentStep(2)
      } else {
        message.error(formatError({ message: res.message }, '提交失败'))
      }
    } catch {
      message.error('提交失败')
    } finally {
      setSubmitting(false)
    }
  }

  const handleReset = () => {
    setCurrentStep(0)
    setTaskId(null)
    setImageUrl('')
    setRecords([])
    setEditableRecords([])
  }

  const updateRecord = (index: number, field: string, value: unknown) => {
    const updated = [...editableRecords]
    updated[index] = { ...updated[index], [field]: value }
    setEditableRecords(updated)
  }

  const columns: DataTableColumn<OcrResultRecord>[] = [
    {
      title: '位点编号',
      key: 'point_id',
      width: 130,
      render: (_: unknown, record: OcrResultRecord, index: number) => (
        <Input
          size="small"
          value={editableRecords[index]?.point_id}
          onChange={(e) => updateRecord(index, 'point_id', e.target.value)}
        />
      ),
    },
    {
      title: '压差值 (Pa)',
      key: 'pressure_value',
      width: 120,
      render: (_: unknown, record: OcrResultRecord, index: number) => (
        <InputNumber
          size="small"
          value={editableRecords[index]?.pressure_value}
          onChange={(v) => updateRecord(index, 'pressure_value', v)}
          style={{ width: 90 }}
        />
      ),
    },
    {
      title: '时段',
      key: 'time_slot',
      width: 100,
      render: (_: unknown, record: OcrResultRecord, index: number) => (
        <Input
          size="small"
          value={editableRecords[index]?.time_slot || ''}
          onChange={(e) => updateRecord(index, 'time_slot', e.target.value)}
        />
      ),
    },
    {
      title: '记录时间',
      key: 'record_time',
      width: 170,
      render: (_: unknown, record: OcrResultRecord, index: number) => (
        <span className="font-mono tabular-nums">{editableRecords[index]?.record_time}</span>
      ),
    },
    {
      title: '记录人',
      key: 'recorder',
      width: 100,
      render: (_: unknown, record: OcrResultRecord, index: number) => (
        <UserLabel name={editableRecords[index]?.recorder} />
      ),
    },
  ]

  return (
    <PageContainer variant="form">
      <PageHeader title="OCR 识别录入" />

      <SectionCard>
        <Steps
          current={currentStep}
          items={[
            { title: '上传图片' },
            { title: '核对结果' },
            { title: '提交完成' },
          ]}
          className="mb-6"
        />

        {currentStep === 0 && (
          <div className="py-12 text-center">
            {uploading ? (
              <Spin size="large" tip="正在识别中..." />
            ) : (
              <Upload.Dragger
                accept="image/*"
                showUploadList={false}
                beforeUpload={handleUpload}
                className="mx-auto max-w-md"
              >
                <p className="mb-4 text-4xl text-[var(--brand-primary)]">
                  <CameraOutlined />
                </p>
                <p className="mb-2 text-lg">点击或拖拽上传图片</p>
                <p className="text-sm text-[var(--text-tertiary)]">
                  支持 JPG、PNG 格式，系统将自动识别压差记录
                </p>
              </Upload.Dragger>
            )}
          </div>
        )}

        {currentStep === 1 && (
          <div>
            <div className="mb-4 flex items-center justify-between">
              <span>共识别到 {editableRecords.length} 条记录，请核对后提交</span>
              <Space>
                <Button onClick={handleReset}>重新上传</Button>
                <Button
                  type="primary"
                  icon={<SendOutlined />}
                  loading={submitting}
                  onClick={handleSubmit}
                >
                  提交
                </Button>
              </Space>
            </div>
            <DataTable<OcrResultRecord>
              tableId="production-pressure-ocr-result"
              columns={columns}
              dataSource={editableRecords}
              rowKey={(_, index) => String(index)}
              pagination={false}
              showTools={false}
              sortMode="server"
              columnFilterMode="manual"
            />
          </div>
        )}

        {currentStep === 2 && (
          <div className="py-12 text-center">
            <p className="mb-4 text-4xl text-[var(--ant-color-success)]">✓</p>
            <p className="mb-4 text-lg">提交成功！</p>
            <Button type="primary" onClick={handleReset}>
              继续录入
            </Button>
          </div>
        )}
      </SectionCard>
    </PageContainer>
  )
}