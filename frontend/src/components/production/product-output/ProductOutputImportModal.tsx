'use client'

import { useState } from 'react'
import { Button, Modal, Space, Upload } from 'antd'
import { FileExcelOutlined } from '@ant-design/icons'
import {
  DataTable,
  StatusBadge,
  type DataTableColumn,
} from '@/components/ui'
import { useAppError } from '@/components/common/AppErrorProvider'
import { formatError } from '@/lib/errors'
import { importProductOutputs, fetchPreviewImport } from '@/actions/product-output'

interface PreviewRecord {
  row_num: number
  workshop: string
  product_name: string
  batch_no: string
  production_date: string
  weight: number
  unit?: string
  is_duplicate: boolean
  product_found: boolean
}

interface InvalidDetail {
  row: number
  error: string
}

interface PreviewImportData {
  total_rows: number
  new_records: number
  duplicate_records: number
  not_found_product: number
  records: PreviewRecord[]
  invalid_details?: InvalidDetail[]
}

interface Props {
  open: boolean
  workshop: string
  productName: string
  onCancel: () => void
  /** 导入成功：回传批次 id 供页面显示「撤销本次导入」 */
  onImported: (batchId: string) => void
  /** 导入成功后刷新列表与汇总 */
  onSuccess: () => void
}

/** Excel 导入产量记录弹窗（预览 → 确认导入，逻辑与迁移前一致） */
export function ProductOutputImportModal({
  open,
  workshop,
  productName,
  onCancel,
  onImported,
  onSuccess,
}: Props) {
  const { message } = useAppError()
  const [previewData, setPreviewData] = useState<PreviewImportData | null>(null)
  const [importFile, setImportFile] = useState<File | null>(null)
  const [importing, setImporting] = useState(false)

  const handleImport = async (file: File) => {
    setImportFile(file)
    const formData = new FormData()
    formData.append('file', file)
    try {
      const response = await fetchPreviewImport(formData) as {
        code: number
        message: string
        data: Record<string, unknown>
      }
      if (response.code === 200) {
        const respData = response.data as unknown as PreviewImportData
        setPreviewData(respData)
        message.info(`预览完成：共 ${respData.total_rows} 行，可导入 ${respData.new_records} 行`)
      } else {
        message.error(formatError({ message: response.message }, '预览失败'))
      }
    } catch {
      message.error('预览失败')
    }
    return false
  }

  const handleConfirmImport = async () => {
    if (!previewData || !importFile) return
    setImporting(true)
    try {
      const formData = new FormData()
      formData.append('file', importFile)
      const response = await importProductOutputs(formData)
      if (response.code === 200) {
        message.success(response.message || '导入成功')
        onImported(response.data?.batch_id ?? '')
        onSuccess()
        setPreviewData(null)
        setImportFile(null)
      } else {
        message.error(formatError({ message: response.message }, '导入失败'))
      }
    } catch {
      message.error('导入失败')
    } finally {
      setImporting(false)
    }
  }

  const handleCancel = () => {
    setPreviewData(null)
    setImportFile(null)
    onCancel()
  }

  const previewColumns: DataTableColumn<PreviewRecord>[] = [
    {
      title: '状态',
      width: 100,
      align: 'center',
      render: (_: unknown, r: PreviewRecord) => {
        if (r.is_duplicate) return <StatusBadge tone="warning">⚠️ 重复</StatusBadge>
        if (!r.product_found) return <StatusBadge tone="error">❌ 未匹配</StatusBadge>
        return <StatusBadge tone="success">✅ 可导入</StatusBadge>
      },
    },
    { title: '行号', dataIndex: 'row_num', width: 60, align: 'center' },
    { title: '车间', dataIndex: 'workshop', width: 90 },
    { title: '产品名称', dataIndex: 'product_name', width: 140, ellipsis: true },
    { title: '批号', dataIndex: 'batch_no', width: 160, ellipsis: true, mono: true },
    { title: '生产日期', dataIndex: 'production_date', width: 110, mono: true },
    {
      title: '重量',
      dataIndex: 'weight',
      width: 90,
      render: (val: number, r: PreviewRecord) => `${val} ${r.unit || 'kg'}`,
    },
    {
      title: '产品匹配',
      width: 90,
      align: 'center',
      render: (_: unknown, r: PreviewRecord) =>
        r.product_found ? (
          <span className="font-bold text-[var(--ant-color-success)]">✓</span>
        ) : (
          <span className="font-bold text-[var(--ant-color-error)]">✗</span>
        ),
    },
  ]

  return (
    <Modal
      title="导入产量记录"
      open={open}
      onCancel={handleCancel}
      footer={
        previewData ? (
          <div className="flex justify-between">
            <Button onClick={() => setPreviewData(null)}>重新选择文件</Button>
            <Button onClick={handleConfirmImport} type="primary" loading={importing}>
              确认导入 {previewData.new_records} 条
            </Button>
          </div>
        ) : null
      }
    >
      <div className="space-y-4">
        <div className="rounded bg-[var(--bg-subtle)] p-4">
          <span className="font-semibold">支持格式：CSV 或 XLSX</span>
          <div className="mt-2 text-xs">
            <span className="font-semibold">列顺序：</span>车间, 产品名称, 批号, 生产日期, 结束日期, 重量, 单位, 备注
          </div>
          <div className="mt-1 block text-xs text-[var(--text-secondary)]">
            示例：{workshop}, {productName}, AM20260601, 2026-06-01, 2026-06-02, 150.5, kg, 第一批
          </div>
        </div>
        <Upload accept=".csv,.xlsx" showUploadList={false} beforeUpload={handleImport}>
          <Button icon={<FileExcelOutlined />} block>
            选择文件导入（CSV 或 XLSX）
          </Button>
        </Upload>
        {previewData && (
          <div className="rounded border p-4">
            <div className="mb-3 flex items-center justify-between">
              <span className="font-semibold">预览结果</span>
              <Space>
                <StatusBadge tone="success">可导入 {previewData.new_records} 条</StatusBadge>
                {previewData.duplicate_records > 0 && (
                  <StatusBadge tone="warning">重复 {previewData.duplicate_records} 条</StatusBadge>
                )}
                {previewData.not_found_product > 0 && (
                  <StatusBadge tone="error">未匹配产品 {previewData.not_found_product} 条</StatusBadge>
                )}
              </Space>
            </div>
            <DataTable<PreviewRecord>
              tableId="production-import-preview"
              columns={previewColumns}
              dataSource={previewData.records}
              rowKey="row_num"
              pagination={false}
              showTools={false}
              scroll={{ y: 350 }}
              rowClassName={(record) => {
                if (record.is_duplicate) return 'bg-[var(--ant-color-warning-bg)]'
                if (!record.product_found) return 'bg-[var(--ant-color-error-bg)]'
                return ''
              }}
            />
            {previewData.invalid_details && previewData.invalid_details.length > 0 && (
              <div className="mt-3 rounded border border-[var(--ant-color-error-border)] bg-[var(--ant-color-error-bg)] p-3">
                <span className="font-semibold text-[var(--ant-color-error)]">
                  无效记录 ({previewData.invalid_details.length} 条):
                </span>
                <ul className="mt-2 max-h-32 list-inside list-disc overflow-y-auto text-sm text-[var(--ant-color-error)]">
                  {previewData.invalid_details.map((item: InvalidDetail, idx: number) => (
                    <li key={idx}>
                      第 {item.row} 行: {item.error}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  )
}