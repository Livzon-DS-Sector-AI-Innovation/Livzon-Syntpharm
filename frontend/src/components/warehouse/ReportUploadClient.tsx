'use client'

import { useRef, useState, useTransition } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Card, List, Tag, Typography } from 'antd'

import { uploadSupplierReport } from '@/actions/warehouse'
import { fetchSupplierReportsClient } from '@/lib/api/client/warehouse'
import { usePermission } from '@/hooks/usePermission'
import { PERM } from '@/lib/permissions/codes'
import type { SupplierReportExtraction } from '@/types/warehouse'
import { ReportReviewPanel } from './ReportReviewPanel'

const { Text } = Typography

const STATUS_LABELS: Record<string, { color: string; label: string }> = {
  pending: { color: 'default', label: '待识别' },
  processing: { color: 'processing', label: '识别中' },
  extracted: { color: 'warning', label: '待校对' },
  confirmed: { color: 'blue', label: '已校对' },
  written_to_excel: { color: 'success', label: '已写请验表' },
  failed: { color: 'error', label: '识别失败' },
}

const RUNNING_STATUSES = new Set(['pending', 'processing'])

interface ReportUploadClientProps {
  initialReports: SupplierReportExtraction[]
  initialTotal: number
  status?: string
  keyword?: string
}

export function ReportUploadClient({
  initialReports,
  initialTotal,
  status,
  keyword,
}: ReportUploadClientProps) {
  const { can, loading } = usePermission()
  const [pending, startTransition] = useTransition()
  const [uploadError, setUploadError] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(initialReports[0]?.id ?? null)
  const fileRef = useRef<HTMLInputElement>(null)
  const queryClient = useQueryClient()

  const { data } = useQuery({
    queryKey: ['warehouse-supplier-reports', status ?? '', keyword ?? ''],
    queryFn: () => fetchSupplierReportsClient({ status, keyword, page: 1, page_size: 50 }),
    initialData: { items: initialReports, total: initialTotal },
    refetchInterval: (query) => {
      const items = query.state.data?.items ?? []
      const busy = items.some(
        (item) =>
          RUNNING_STATUSES.has(item.status) ||
          item.excel_write_status === 'pending' ||
          item.excel_write_status === 'running',
      )
      return busy ? 4000 : false
    },
  })

  const items = data?.items ?? []
  const selected = items.find((item) => item.id === selectedId) ?? items[0] ?? null

  const onUpload = () => {
    const file = fileRef.current?.files?.[0]
    if (!file) {
      setUploadError('请先选择报告单文件')
      return
    }
    setUploadError(null)
    const formData = new FormData()
    formData.append('file', file)
    startTransition(async () => {
      const response = await uploadSupplierReport(formData)
      if (response.code >= 400) {
        setUploadError(response.message || '上传失败')
        return
      }
      if (fileRef.current) fileRef.current.value = ''
      await queryClient.invalidateQueries({ queryKey: ['warehouse-supplier-reports'] })
      if (response.data?.id) setSelectedId(response.data.id)
    })
  }

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['warehouse-supplier-reports'] })
  }

  return (
    <div className="space-y-4">
      <Card size="small" className="border-[var(--color-hairline)]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <Text strong className="text-[15px]">
              上传供应商报告单
            </Text>
            <div className="mt-1 text-[12px] text-[var(--color-steel)]">
              支持 PDF / JPG / PNG / WEBP，上传后自动识别；识别结果需人工校对确认后才能写入请验表
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileRef}
              type="file"
              accept="application/pdf,image/jpeg,image/png,image/webp"
              className="block w-[260px] cursor-pointer rounded-lg border border-[var(--color-hairline-strong)] bg-white px-3 py-2 text-[13px]"
            />
            {!loading && can(PERM.warehouseReportExtractCreate) ? (
              <Button type="primary" loading={pending} onClick={onUpload}>
                上传并识别
              </Button>
            ) : null}
          </div>
        </div>
        {uploadError ? <Alert className="mt-3" type="error" showIcon message={uploadError} /> : null}
      </Card>

      <div className="grid gap-4 xl:grid-cols-[320px_minmax(0,1fr)]">
        <Card size="small" title="识别任务" className="border-[var(--color-hairline)]">
          <List
            size="small"
            dataSource={items}
            locale={{ emptyText: '还没有上传记录' }}
            renderItem={(item) => {
              const meta = STATUS_LABELS[item.status] ?? { color: 'default', label: item.status }
              const active = selected?.id === item.id
              return (
                <List.Item
                  className={`cursor-pointer rounded-lg px-2 ${active ? 'bg-[var(--color-surface)]' : ''}`}
                  onClick={() => setSelectedId(item.id)}
                >
                  <div className="w-full">
                    <div className="flex items-center justify-between gap-2">
                      <Text className="text-[13px]" ellipsis style={{ maxWidth: 180 }}>
                        {item.file_name}
                      </Text>
                      <Tag color={meta.color}>{meta.label}</Tag>
                    </div>
                    <div className="mt-1 text-[12px] text-[var(--color-steel)]">
                      {item.created_at ? new Date(item.created_at).toLocaleString('zh-CN') : '—'}
                    </div>
                  </div>
                </List.Item>
              )
            }}
          />
        </Card>

        <ReportReviewPanel report={selected} onSaved={refresh} />
      </div>
    </div>
  )
}