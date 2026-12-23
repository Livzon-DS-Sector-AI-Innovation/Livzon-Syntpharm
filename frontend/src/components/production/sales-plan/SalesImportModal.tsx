'use client'

import { useState } from 'react'
import { Alert, Button, Form, Input, InputNumber, Modal, Radio, Select, Space, Typography, Upload } from 'antd'
import { DownloadOutlined, FileExcelOutlined } from '@ant-design/icons'
import { useQuery } from '@tanstack/react-query'
import { DataTable, StatusBadge, type DataTableColumn } from '@/components/ui'
import { useAppError } from '@/components/common/AppErrorProvider'
import { usePermission } from '@/hooks/usePermission'
import { PERM } from '@/lib/permissions/codes'
import type { components } from '@/types/generated/schema'
import { queryKeys } from '@/lib/query/keys'
import { fetchProductCatalog } from '@/lib/api/client/production'
import { PRODUCT_STANDARD, productionStatusMeta } from '@/lib/production/status-map'
import { unwrapResponse } from '@/lib/api/envelope'
import {
  createStockSnapshot,
  importSalesImport,
  importSalesLines,
  previewSalesImport,
  previewSalesLinesImport,
  undoSalesImport,
} from '@/actions/production'
import type { SalesImportKind } from '@/lib/api/server/production'

type Schemas = components['schemas']
type SalesImportPreview =
  | Schemas['SalesLineImportPreviewResponse']
  | Schemas['ShipmentImportPreviewResponse']
  | Schemas['InvoiceImportPreviewResponse']
  | Schemas['StockSnapshotImportPreviewResponse']
type PreviewRow = Record<string, unknown>
type ImportTabKind = SalesImportKind | 'sales-lines'

type PreviewState = {
  total: number
  valid: number
  errors: Schemas['ImportErrorRow'][]
  records: PreviewRow[]
}

const KIND_OPTIONS: { value: ImportTabKind; label: string }[] = [
  { value: 'shipments', label: '发货单导入' },
  { value: 'invoices', label: '开票记录导入' },
  { value: 'stock-snapshots', label: '结账库存导入' },
  { value: 'sales-lines', label: '计划明细导入（吨→KG）' },
]

const KIND_HINT: Record<ImportTabKind, string> = {
  shipments: '列：发货单号 / 客户 / 品名 / 标准 / 数量 / 单位(T 或 KG) / 发货日期 / 批号',
  invoices: '列：发票号 / 客户 / 品名 / 标准 / 数量 / 单位(T 或 KG) / 开票日期',
  'stock-snapshots': '列：计划月份(YYYY-MM) / 品名 / 标准 / 结账库存 / 单位(T 或 KG) / 备注',
  'sales-lines': '列：品名 / 标准 / 客户 / 计划数量 / 单位(T 或 KG) / 业务员 / 备注（导入到当前计划）',
}

function formatKg(value: unknown): string {
  if (value === null || value === undefined) return '—'
  return Number(value).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function previewColumns(kind: ImportTabKind): DataTableColumn<PreviewRow>[] {
  const base: DataTableColumn<PreviewRow>[] = [
    { title: '行号', dataIndex: 'row_num', width: 60 },
  ]
  if (kind === 'sales-lines') {
    return [
      ...base,
      { title: '品名', dataIndex: 'product_name', width: 140 },
      { title: '标准', dataIndex: 'standard', width: 100 },
      { title: '客户', dataIndex: 'customer_name', width: 140 },
      { title: '业务员', dataIndex: 'salesperson_name', width: 100 },
      { title: '数量', dataIndex: 'quantity', width: 90 },
      { title: '单位', dataIndex: 'unit', width: 60 },
      { title: '折算 KG', dataIndex: 'planned_qty_kg', width: 110, render: (_, r) => formatKg(r.planned_qty_kg) },
      { title: '备注', dataIndex: 'remark', width: 120 },
    ]
  }
  if (kind === 'shipments') {
    return [
      ...base,
      { title: '发货单号', dataIndex: 'shipment_no', width: 120 },
      { title: '客户', dataIndex: 'customer_name', width: 140 },
      { title: '品名', dataIndex: 'product_name', width: 140 },
      { title: '标准', dataIndex: 'standard', width: 100 },
      { title: '数量', dataIndex: 'quantity', width: 90 },
      { title: '单位', dataIndex: 'unit', width: 60 },
      { title: '折算 KG', dataIndex: 'shipped_qty_kg', width: 110, render: (_, r) => formatKg(r.shipped_qty_kg) },
      { title: '发货日期', dataIndex: 'shipped_date', width: 110 },
      { title: '批号', dataIndex: 'batch_no', width: 100 },
    ]
  }
  if (kind === 'invoices') {
    return [
      ...base,
      { title: '发票号', dataIndex: 'invoice_no', width: 120 },
      { title: '客户', dataIndex: 'customer_name', width: 140 },
      { title: '品名', dataIndex: 'product_name', width: 140 },
      { title: '标准', dataIndex: 'standard', width: 100 },
      { title: '数量', dataIndex: 'quantity', width: 90 },
      { title: '单位', dataIndex: 'unit', width: 60 },
      { title: '折算 KG', dataIndex: 'invoiced_qty_kg', width: 110, render: (_, r) => formatKg(r.invoiced_qty_kg) },
      { title: '开票日期', dataIndex: 'invoice_date', width: 110 },
    ]
  }
  return [
    ...base,
    { title: '计划月份', dataIndex: 'plan_month', width: 100 },
    { title: '品名', dataIndex: 'product_name', width: 140 },
    { title: '标准', dataIndex: 'standard', width: 100 },
    { title: '数量', dataIndex: 'quantity', width: 90 },
    { title: '单位', dataIndex: 'unit', width: 60 },
    { title: '折算 KG', dataIndex: 'closing_stock_kg', width: 110, render: (_, r) => formatKg(r.closing_stock_kg) },
    { title: '备注', dataIndex: 'remark', width: 120 },
  ]
}

export interface SalesImportModalProps {
  open: boolean
  planId: string
  planMonth?: string
  canDownloadTemplate: boolean
  onCancel: () => void
  onChanged: () => void | Promise<void>
}

/** 销售导入弹窗：发货单 / 开票 / 结账库存（模板下载 → 预览 → 确认导入 → 撤销）。 */
export function SalesImportModal({
  open,
  planId,
  planMonth,
  canDownloadTemplate,
  onCancel,
  onChanged,
}: SalesImportModalProps) {
  const { message } = useAppError()
  const { can } = usePermission()
  const [kind, setKind] = useState<ImportTabKind>('shipments')
  const [preview, setPreview] = useState<PreviewState | null>(null)
  const [importFile, setImportFile] = useState<File | null>(null)
  const [previewing, setPreviewing] = useState(false)
  const [importing, setImporting] = useState(false)
  const [undoBatchId, setUndoBatchId] = useState<string | null>(null)
  const [manualForm] = Form.useForm()

  const { data: productsData } = useQuery({
    queryKey: queryKeys.planMasterProducts,
    queryFn: () => fetchProductCatalog(),
    enabled: open && kind === 'stock-snapshots',
  })
  const products = productsData?.items ?? []

  const handleKindChange = (value: ImportTabKind) => {
    setKind(value)
    setPreview(null)
    setImportFile(null)
  }

  const handleClose = () => {
    setKind('shipments')
    setPreview(null)
    setImportFile(null)
    if (kind === 'stock-snapshots') manualForm.resetFields()
    onCancel()
  }

  const handlePreview = async (file: File) => {
    setImportFile(file)
    setPreview(null)
    setPreviewing(true)
    try {
      const formData = new FormData()
      formData.append('file', file)
      const response =
        kind === 'sales-lines' ? await previewSalesLinesImport(formData) : await previewSalesImport(kind, formData)
      if (response.code === 200) {
        const data = unwrapResponse<SalesImportPreview>(response)
        setPreview({
          total: data.total_count,
          valid: data.valid_count,
          errors: data.errors ?? [],
          records: data.records ?? [],
        })
      } else {
        message.error(response.message || '预览失败')
      }
    } catch (error) {
      message.error(error instanceof Error ? error.message : '预览失败')
    } finally {
      setPreviewing(false)
    }
    return false
  }

  const handleConfirmImport = async () => {
    if (!importFile) return
    setImporting(true)
    try {
      const formData = new FormData()
      formData.append('file', importFile)
      const response =
        kind === 'sales-lines' ? await importSalesLines(planId, formData) : await importSalesImport(planId, kind, formData)
      if (response.code === 200) {
        const data = unwrapResponse<Schemas['SalesImportResultResponse']>(response)
        message.success(`成功导入 ${data?.imported ?? 0} 条`)
        setUndoBatchId(data?.import_batch_id ?? null)
        setPreview(null)
        setImportFile(null)
        await onChanged()
      } else {
        message.error(response.message || '导入失败')
      }
    } catch (error) {
      message.error(error instanceof Error ? error.message : '导入失败')
    } finally {
      setImporting(false)
    }
  }

  const handleUndo = async () => {
    if (!undoBatchId) return
    try {
      const response = await undoSalesImport(planId, undoBatchId)
      if (response.code === 200) {
        message.success('已撤销本次导入')
        setUndoBatchId(null)
        await onChanged()
      } else {
        message.error(response.message || '撤销失败')
      }
    } catch (error) {
      message.error(error instanceof Error ? error.message : '撤销失败')
    }
  }

  const handleManualAdd = async () => {
    if (!planMonth) return
    const values = await manualForm.validateFields()
    try {
      const response = await createStockSnapshot(planId, {
        plan_month: planMonth,
        product_id: values.product_id,
        closing_stock_kg: String(values.closing_stock_kg),
        remark: values.remark || null,
      })
      if (response.code === 200) {
        message.success('结账库存已保存')
        manualForm.resetFields()
        await onChanged()
      } else {
        message.error(response.message || '保存失败')
      }
    } catch (error) {
      message.error(error instanceof Error ? error.message : '保存失败')
    }
  }

  return (
    <Modal
      title="销售导入"
      open={open}
      onCancel={handleClose}
      width={960}
      footer={
        <Space>
          {undoBatchId && can(PERM.salesImportsDelete) && (
            <Button onClick={() => void handleUndo()}>撤销本次导入</Button>
          )}
          <Button onClick={handleClose}>关闭</Button>
          <Button type="primary" loading={importing} disabled={!preview || preview.errors.length > 0} onClick={() => void handleConfirmImport()}>
            确认导入 {preview?.valid ?? 0} 条
          </Button>
        </Space>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <Radio.Group
            optionType="button"
            value={kind}
            options={KIND_OPTIONS}
            onChange={(e) => handleKindChange(e.target.value as ImportTabKind)}
          />
          {canDownloadTemplate && (
            <Button
              size="small"
              icon={<DownloadOutlined />}
              onClick={() => window.open(`/api/v1/production/sales-imports/templates/${kind}`)}
            >
              下载模板
            </Button>
          )}
        </div>
        <Alert
          type="info"
          showIcon
          message={`模板列：${KIND_HINT[kind]}`}
          description="单位 T 自动乘以 1000 换算为 KG 存储（1 吨 = 1000KG），全表统一 KG 两位小数；导入条数须与模板一致。"
        />
        <Upload
          accept=".csv,.xlsx,.xls"
          showUploadList={false}
          beforeUpload={handlePreview}
          disabled={previewing}
        >
          <Button icon={<FileExcelOutlined />} loading={previewing}>
            选择文件（CSV 或 Excel）
          </Button>
        </Upload>
        {preview && (
          <div className="rounded border p-3">
            <div className="mb-2 flex items-center gap-2">
              <Typography.Text strong>预览结果</Typography.Text>
              <StatusBadge tone="success">可导入 {preview.valid} 条</StatusBadge>
              <Typography.Text type="secondary" className="text-[length:var(--fs-caption)]">
                共 {preview.total} 行
              </Typography.Text>
              {preview.errors.length > 0 && (
                <StatusBadge tone="error">错误 {preview.errors.length} 行（须修正后再导入）</StatusBadge>
              )}
            </div>
            <DataTable<PreviewRow>
              tableId="production-sales-import-preview"
              rowKey="row_num"
              columns={previewColumns(kind)}
              dataSource={preview.records}
              pagination={false}
              showTools={false}
              sortMode="server"
              columnFilterMode="manual"
              scroll={{ x: 900, y: 260 }}
            />
            {preview.errors.length > 0 && (
              <Alert
                className="mt-2"
                type="error"
                showIcon
                message={`错误明细（${preview.errors.length} 行）`}
                description={
                  <div className="max-h-32 overflow-y-auto">
                    {preview.errors.map((item) => (
                      <div key={item.row_num}>
                        第 {item.row_num} 行：{item.message}
                      </div>
                    ))}
                  </div>
                }
              />
            )}
          </div>
        )}
        {kind === 'stock-snapshots' && planMonth && (
          <div className="rounded border p-3">
            <Typography.Text strong>手工录入结账库存（{planMonth}）</Typography.Text>
            <Form form={manualForm} layout="inline" className="flex flex-wrap gap-2">
              <Form.Item name="product_id" rules={[{ required: true, message: '请选择产品' }]}>
                <Select
                  showSearch
                  optionFilterProp="label"
                  style={{ width: 220 }}
                  placeholder="产品（品名 + 标准）"
                  options={products.map((item) => ({
                    value: item.id,
                    label: `${item.name} · ${productionStatusMeta(PRODUCT_STANDARD, item.standard).label}`,
                  }))}
                />
              </Form.Item>
              <Form.Item name="closing_stock_kg" rules={[{ required: true, message: '请输入数量' }]}>
                <InputNumber min={0} precision={2} addonAfter="KG" placeholder="结账库存" style={{ width: 170 }} />
              </Form.Item>
              <Form.Item name="remark">
                <Input placeholder="备注" style={{ width: 170 }} />
              </Form.Item>
              <Form.Item>
                {can(PERM.stockSnapshotsCreate) && (
                  <Button onClick={() => void handleManualAdd()}>保存</Button>
                )}
              </Form.Item>
            </Form>
          </div>
        )}
      </div>
    </Modal>
  )
}
