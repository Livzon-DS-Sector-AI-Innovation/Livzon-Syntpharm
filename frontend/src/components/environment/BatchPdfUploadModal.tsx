'use client'

import { useState } from 'react'
import { Alert, Button, List, Modal, Progress, Space, Upload } from 'antd'
import { useAppError } from '@/components/common/AppErrorProvider'
import { InboxOutlined, ReloadOutlined } from '@ant-design/icons'
import { useQuery } from '@tanstack/react-query'
import type { UploadFile } from 'antd'
import { retryReportDocumentAction, uploadReportBatchAction } from '@/actions/environment'
import { StatusBadge } from '@/components/ui'
import { fetchReportBatch } from '@/lib/api/client/environment'
import { queryKeys } from '@/lib/query/keys'
import type { EnvReportBatchItem, EnvReportType } from '@/types/environment'
import { BATCH_STATUS_META, DOC_PARSE_STATUS_META } from './constants'

interface BatchPdfUploadModalProps {
  open: boolean
  reportType: EnvReportType
  title: string
  onClose: () => void
  onCompleted?: () => void
}

export default function BatchPdfUploadModal({
  open,
  reportType,
  title,
  onClose,
  onCompleted,
}: BatchPdfUploadModalProps) {
  const { message } = useAppError()
  const [fileList, setFileList] = useState<UploadFile[]>([])
  const [uploading, setUploading] = useState(false)
  const [batchId, setBatchId] = useState<string | null>(null)
  const [retryingDocId, setRetryingDocId] = useState<string | null>(null)

  const batchQuery = useQuery({
    queryKey: queryKeys.envBatch(batchId),
    queryFn: () => fetchReportBatch(batchId as string),
    enabled: Boolean(batchId) && open,
    refetchInterval: (state) => {
      const status = state.state.data?.status
      if (!status || status === 'queued' || status === 'processing') {
        return 1500
      }
      return false
    },
  })

  const batch: EnvReportBatchItem | undefined = batchQuery.data
  const percent =
    batch && batch.total_files > 0 ? Math.round((batch.processed_files / batch.total_files) * 100) : 0

  const handleUpload = async () => {
    if (fileList.length === 0) {
      message.warning('请先选择至少一份 PDF 检测报告')
      return
    }
    const formData = new FormData()
    for (const item of fileList) {
      const rawFile = item.originFileObj
      if (rawFile) {
        formData.append('files', rawFile)
      }
    }
    setUploading(true)
    try {
      const res = (await uploadReportBatchAction(reportType, formData)) as { data?: EnvReportBatchItem }
      const createdId = res?.data?.id
      if (createdId) {
        setBatchId(createdId)
        setFileList([])
        message.success('已提交识别任务，正在逐份解析')
      } else {
        message.error('提交失败，未返回批次 ID')
      }
    } catch (err) {
      message.error(err instanceof Error ? err.message : '上传失败，请重试')
    } finally {
      setUploading(false)
    }
  }

  const handleRetryDoc = async (docId: string) => {
    setRetryingDocId(docId)
    try {
      await retryReportDocumentAction(docId, reportType)
      message.success('已重新提交识别')
      await batchQuery.refetch()
    } catch (err) {
      message.error(err instanceof Error ? err.message : '重试失败')
    } finally {
      setRetryingDocId(null)
    }
  }

  const handleClose = () => {
    if (batch && batch.status !== 'queued' && batch.status !== 'processing') {
      onCompleted?.()
    }
    setBatchId(null)
    setFileList([])
    onClose()
  }

  const batchMeta = batch ? (BATCH_STATUS_META[batch.status] ?? { label: batch.status, tone: 'neutral' as const }) : null

  return (
    <Modal
      open={open}
      title={title}
      width={680}
      onCancel={handleClose}
      footer={
        <Space>
          <Button onClick={handleClose}>{batch ? '关闭并刷新清单' : '取消'}</Button>
          {!batch && (
            <Button type="primary" loading={uploading} onClick={handleUpload}>
              开始上传并识别
            </Button>
          )}
        </Space>
      }
      destroyOnHidden
    >
      {!batch ? (
        <div className="space-y-3">
          <Alert
            type="info"
            showIcon
            message="支持一次选择多份 PDF 检测报告，系统自动识别后进入「待核对清单」，人工核对确认后才会正式入台账。"
          />
          <Upload.Dragger
            accept=".pdf,application/pdf"
            multiple
            beforeUpload={() => false}
            fileList={fileList}
            onChange={({ fileList: next }) => setFileList(next)}
          >
            <p className="ant-upload-drag-icon">
              <InboxOutlined />
            </p>
            <p className="ant-upload-text">点击或拖拽 PDF 检测报告到此区域</p>
            <p className="ant-upload-hint">支持文字型 PDF 与扫描件 PDF，非检测报告文件将被拦截提示</p>
          </Upload.Dragger>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium text-[var(--text-primary)]">识别进度</span>
              {batchMeta && <StatusBadge tone={batchMeta.tone}>{batchMeta.label}</StatusBadge>}
            </div>
            <span className="text-xs text-[var(--text-secondary)]">
              已处理 {batch.processed_files} / {batch.total_files}（失败 {batch.failed_files}）
            </span>
          </div>
          <Progress
            percent={percent}
            status={batch.status === 'failed' ? 'exception' : batch.status === 'completed' ? 'success' : 'active'}
          />
          <List
            bordered
            size="small"
            dataSource={batch.documents ?? []}
            renderItem={(doc) => {
              const docMeta = DOC_PARSE_STATUS_META[doc.parse_status] ?? {
                label: doc.parse_status,
                tone: 'neutral' as const,
              }
              return (
                <List.Item
                  actions={
                    doc.parse_status === 'failed'
                      ? [
                          <Button
                            key="retry"
                            size="small"
                            icon={<ReloadOutlined />}
                            loading={retryingDocId === doc.id}
                            onClick={() => handleRetryDoc(doc.id)}
                          >
                            重试
                          </Button>,
                        ]
                      : undefined
                  }
                >
                  <List.Item.Meta
                    title={
                      <Space size={8} wrap>
                        <span className="text-sm">{doc.file_name}</span>
                        <StatusBadge tone={docMeta.tone}>{docMeta.label}</StatusBadge>
                        {doc.is_duplicate_file && <StatusBadge tone="warning">历史重复文件</StatusBadge>}
                      </Space>
                    }
                    description={
                      doc.parse_error ? (
                        <span className="text-xs text-[var(--status-danger)]">{doc.parse_error}</span>
                      ) : doc.parse_status === 'parsed' ? (
                        <span className="text-xs text-[var(--text-secondary)]">
                          识别通道：{doc.parse_channel === 'vision' ? '视觉识别' : '文本解析'} · 提取 {doc.extracted_count} 条待核对记录
                        </span>
                      ) : null
                    }
                  />
                </List.Item>
              )
            }}
          />
        </div>
      )}
    </Modal>
  )
}
