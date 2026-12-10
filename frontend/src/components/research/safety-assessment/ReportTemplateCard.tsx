'use client'

import { useState, useTransition } from 'react'
import { App, Button, Card, Descriptions, Empty, Popconfirm, Space, Upload } from 'antd'
import { DeleteOutlined, DownloadOutlined, UploadOutlined } from '@ant-design/icons'

import { deleteReportTemplateAction, uploadReportTemplateAction } from '@/actions/research/safety-assessment'
import type { SaReportTemplate } from '@/types/research/safety-assessment'

interface ReportTemplateCardProps {
  templates: SaReportTemplate[]
  /** 需要 research:safety-assessment:template 权限 */
  canManage: boolean
}

function formatSize(bytes: number | null): string {
  if (!bytes) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function formatTime(value: string | null): string {
  if (!value) return '—'
  // 后端给的是 UTC ISO，这里转成浏览器本地时间展示
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

/** 母本下载同样走附件代理（模板对象键在 safety-assessment/templates 下） */
function downloadUrl(objectKey: string, fileName: string | null): string {
  const query = new URLSearchParams({ object_key: objectKey })
  if (fileName) query.set('file_name', fileName)
  return `/files/safety-assessment?${query.toString()}`
}

/**
 * 报告模板管理卡片（对应原系统「设置 → 报告模板」）。
 *
 * 母本是覆盖式记录：上传新模板会替换现有模板；删除后列表会自动重新播种内置母本，
 * 因此永远至少有一份可用母本，不会出现"删完导不出报告"。
 */
export function ReportTemplateCard({ templates, canManage }: ReportTemplateCardProps) {
  const { message } = App.useApp()
  const [pending, startTransition] = useTransition()
  const [rows, setRows] = useState<SaReportTemplate[]>(templates)

  const current = rows[0] ?? null

  function handleUpload(file: File) {
    startTransition(async () => {
      const formData = new FormData()
      formData.append('file', file)
      const result = await uploadReportTemplateAction(formData)
      if (!result.ok) {
        message.error(result.message)
        return
      }
      setRows(result.templates)
      message.success('母本已替换')
    })
  }

  function handleDelete() {
    if (!current) return
    startTransition(async () => {
      const result = await deleteReportTemplateAction(current.id)
      if (!result.ok) {
        message.error(result.message)
        return
      }
      setRows(result.templates)
      message.success('已作废当前母本，已自动恢复内置母本')
    })
  }

  return (
    <Card size="small" title="报告模板" styles={{ body: { padding: 16 } }}>
      <div style={{ fontSize: 12, color: '#86909C', marginBottom: 12 }}>
        工艺安全评估报告以 .docx 母本为基础生成，上传新模板会替换现有模板。
        母本需包含全部占位符（如 <code>{'{{ project_name }}'}</code>），否则会被拒收。
      </div>

      {current ? (
        <>
          <Descriptions
            size="small"
            bordered
            column={1}
            styles={{ label: { width: 120 } }}
            items={[
              { key: 'name', label: '文件名', children: current.file_name || '—' },
              { key: 'size', label: '大小', children: formatSize(current.file_size) },
              { key: 'time', label: '上传时间', children: formatTime(current.updated_at) },
            ]}
          />

          {canManage && (
            <Space size={8} style={{ marginTop: 12 }} wrap>
              <Upload
                accept=".docx"
                showUploadList={false}
                maxCount={1}
                disabled={pending}
                beforeUpload={(file) => {
                  handleUpload(file)
                  return false
                }}
              >
                <Button type="primary" icon={<UploadOutlined />} loading={pending}>
                  替换模板
                </Button>
              </Upload>

              {current.file_object_key && (
                <a
                  href={downloadUrl(current.file_object_key, current.file_name)}
                  target="_blank"
                  rel="noreferrer"
                >
                  <Button icon={<DownloadOutlined />}>下载模板</Button>
                </a>
              )}

              <Popconfirm
                title="作废当前母本？"
                description="作废后会恢复内置母本；已导出的报告不受影响。"
                okText="作废"
                cancelText="取消"
                okButtonProps={{ danger: true }}
                onConfirm={handleDelete}
              >
                <Button danger icon={<DeleteOutlined />} loading={pending}>
                  删除
                </Button>
              </Popconfirm>
            </Space>
          )}
        </>
      ) : (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有可用母本，刷新后会自动生成内置母本" />
      )}
    </Card>
  )
}