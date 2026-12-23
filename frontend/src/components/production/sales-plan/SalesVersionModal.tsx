'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Alert, Button, Modal, Space, Typography } from 'antd'
import { useQuery } from '@tanstack/react-query'
import { DataTable, StatusBadge, type DataTableColumn } from '@/components/ui'
import { UserLabel } from '@/components/common/UserAvatar'
import type { components } from '@/types/generated/schema'
import { queryKeys } from '@/lib/query/keys'
import { fetchSalesLines, fetchSalesSummaries, fetchSalesVersions } from '@/lib/api/client/production'
import { unwrapResponse } from '@/lib/api/envelope'
import { formatDateTime } from '@/lib/production/plan-format'
import { PRODUCT_STANDARD, SALES_PLAN_STATUS, productionStatusMeta } from '@/lib/production/status-map'
import { reviseSalesPlan } from '@/actions/production'

type Schemas = components['schemas']
type Head = Schemas['SalesPlanHeadResponse']
type Line = Schemas['SalesLineResponse']

interface DiffRow {
  key: string
  kind: '新增' | '删除' | '变更'
  product: string
  customer: string
  field: string
  before: string
  after: string
}

function standardLabel(standard: string): string {
  return productionStatusMeta(PRODUCT_STANDARD, standard).label
}

function formatQty(value: string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—'
  return Number(value).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function buildDiff(
  baseLines: Line[],
  baseSummaries: Schemas['SalesSummaryRow'][],
  curLines: Line[],
  curSummaries: Schemas['SalesSummaryRow'][],
): DiffRow[] {
  const rows: DiffRow[] = []
  const lineKey = (line: Line) =>
    `${line.product_id}|${line.standard}|${line.customer_id}|${line.salesperson_id}`
  const baseMap = new Map(baseLines.map((line) => [lineKey(line), line]))
  const curMap = new Map(curLines.map((line) => [lineKey(line), line]))

  const lineProduct = (line: Line) => `${line.product_name} / ${standardLabel(line.standard)}`

  curMap.forEach((line, key) => {
    const prev = baseMap.get(key)
    if (!prev) {
      rows.push({
        key: `add-${key}`,
        kind: '新增',
        product: lineProduct(line),
        customer: line.customer_name,
        field: '计划数量(KG)',
        before: '—',
        after: formatQty(line.planned_qty_kg),
      })
      return
    }
    if (prev.planned_qty_kg !== line.planned_qty_kg) {
      rows.push({
        key: `qty-${key}`,
        kind: '变更',
        product: lineProduct(line),
        customer: line.customer_name,
        field: '计划数量(KG)',
        before: formatQty(prev.planned_qty_kg),
        after: formatQty(line.planned_qty_kg),
      })
    }
    if ((prev.delivery_date ?? '') !== (line.delivery_date ?? '')) {
      rows.push({
        key: `delivery-${key}`,
        kind: '变更',
        product: lineProduct(line),
        customer: line.customer_name,
        field: '交期',
        before: prev.delivery_date || '待排产',
        after: line.delivery_date || '待排产',
      })
    }
    if ((prev.remark ?? '') !== (line.remark ?? '')) {
      rows.push({
        key: `remark-${key}`,
        kind: '变更',
        product: lineProduct(line),
        customer: line.customer_name,
        field: '备注',
        before: prev.remark || '—',
        after: line.remark || '—',
      })
    }
  })
  baseMap.forEach((line, key) => {
    if (!curMap.has(key)) {
      rows.push({
        key: `del-${key}`,
        kind: '删除',
        product: lineProduct(line),
        customer: line.customer_name,
        field: '计划数量(KG)',
        before: formatQty(line.planned_qty_kg),
        after: '—',
      })
    }
  })

  const summaryKey = (row: Schemas['SalesSummaryRow']) => `${row.product_id}|${row.standard}`
  const baseSummaryMap = new Map(baseSummaries.map((row) => [summaryKey(row), row]))
  const curSummaryMap = new Map(curSummaries.map((row) => [summaryKey(row), row]))
  const summaryProduct = (row: Schemas['SalesSummaryRow']) =>
    `${row.product_name} / ${standardLabel(row.standard)}`

  curSummaryMap.forEach((row, key) => {
    const prev = baseSummaryMap.get(key)
    if (!prev) {
      rows.push({
        key: `s-add-${key}`,
        kind: '新增',
        product: summaryProduct(row),
        customer: '（汇总行）',
        field: '销量(KG)',
        before: '—',
        after: formatQty(row.sales_qty_kg),
      })
      return
    }
    const compareFields: { field: string; before: string; after: string }[] = [
      { field: '销量(KG)', before: formatQty(prev.sales_qty_kg), after: formatQty(row.sales_qty_kg) },
      { field: '已定(KG)', before: formatQty(prev.confirmed_qty_kg), after: formatQty(row.confirmed_qty_kg) },
      { field: '待定(KG)', before: formatQty(prev.pending_qty_kg), after: formatQty(row.pending_qty_kg) },
      { field: '空白状态', before: prev.blank_status || '—', after: row.blank_status || '—' },
      { field: '差异说明', before: prev.diff_note || '—', after: row.diff_note || '—' },
    ]
    compareFields.forEach((item) => {
      if (item.before !== item.after) {
        rows.push({
          key: `s-${key}-${item.field}`,
          kind: '变更',
          product: summaryProduct(row),
          customer: '（汇总行）',
          field: item.field,
          before: item.before,
          after: item.after,
        })
      }
    })
  })
  baseSummaryMap.forEach((row, key) => {
    if (!curSummaryMap.has(key)) {
      rows.push({
        key: `s-del-${key}`,
        kind: '删除',
        product: summaryProduct(row),
        customer: '（汇总行）',
        field: '销量(KG)',
        before: formatQty(row.sales_qty_kg),
        after: '—',
      })
    }
  })
  return rows
}

export interface SalesVersionModalProps {
  open: boolean
  planId: string
  onCancel: () => void
  onRevised: (newPlanId: string) => void
  onError: (message: string) => void
}

/** 版本历史：滚动更新生成新版本、历史版本可查、与当前版本 Diff 对比。 */
export function SalesVersionModal({ open, planId, onCancel, onRevised, onError }: SalesVersionModalProps) {
  const [revising, setRevising] = useState(false)
  const [compareId, setCompareId] = useState<string | null>(null)

  const { data: versions = [], isLoading } = useQuery({
    queryKey: queryKeys.salesVersions(planId),
    queryFn: () => fetchSalesVersions(planId),
    enabled: open,
  })

  const latest = versions.length > 0 ? versions[versions.length - 1] : null
  const isLatest = latest?.id === planId
  const canRevise = isLatest && (latest?.status === 'approved' || latest?.status === 'submitted')

  const { data: diffRows = [], isFetching: diffLoading } = useQuery({
    queryKey: ['sales-version-compare', compareId, planId],
    queryFn: async () => {
      const [baseLines, baseSummaries, curLines, curSummaries] = await Promise.all([
        fetchSalesLines(compareId!),
        fetchSalesSummaries(compareId!),
        fetchSalesLines(planId),
        fetchSalesSummaries(planId),
      ])
      return buildDiff(baseLines, baseSummaries.rows, curLines, curSummaries.rows)
    },
    enabled: open && !!compareId,
  })

  const handleRevise = async () => {
    if (!latest) return
    setRevising(true)
    try {
      const response = await reviseSalesPlan(latest.id)
      if (response.code === 200) {
        const created = unwrapResponse<Head>(response)
        onRevised(created.id)
      } else {
        onError(response.message || '滚动更新失败')
      }
    } catch (error) {
      onError(error instanceof Error ? error.message : '滚动更新失败')
    } finally {
      setRevising(false)
    }
  }

  const versionColumns: DataTableColumn<Head>[] = [
    {
      title: '版本',
      dataIndex: 'version',
      width: 80,
      render: (_, record) => (
        <Space size={4}>
          <span className="tabular-nums">v{record.version}</span>
          {record.id === planId && <StatusBadge tone="info">当前查看</StatusBadge>}
        </Space>
      ),
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 100,
      render: (_, record) => {
        const meta = productionStatusMeta(SALES_PLAN_STATUS, record.status)
        return <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
      },
    },
    { title: '计划月份', dataIndex: 'plan_month', width: 100 },
    {
      title: '制表人 / 制表时间',
      key: 'prepared',
      width: 200,
      render: (_, record) => (
        <span className="text-[length:var(--fs-caption)]">
          <UserLabel name={record.prepared_by_name} />
          {record.prepared_at ? ` · ${formatDateTime(record.prepared_at)}` : ''}
        </span>
      ),
    },
    {
      title: '批准人 / 批准时间',
      key: 'approved',
      width: 200,
      render: (_, record) =>
        record.approved_by_name ? (
          <span className="text-[length:var(--fs-caption)]">
            <UserLabel name={record.approved_by_name} />
            {record.approved_at ? ` · ${formatDateTime(record.approved_at)}` : ''}
          </span>
        ) : (
          '—'
        ),
    },
    {
      title: '操作',
      key: 'action',
      width: 180,
      render: (_, record) => (
        <Space size="small">
          {record.id !== planId && (
            <Link href={`/production/sales-plan/${record.id}`}>
              <Button type="link" size="small">
                查看
              </Button>
            </Link>
          )}
          {record.id !== planId && (
            <Button
              type="link"
              size="small"
              onClick={() => setCompareId(record.id === compareId ? null : record.id)}
            >
              {record.id === compareId ? '收起对比' : '与当前对比'}
            </Button>
          )}
        </Space>
      ),
    },
  ]

  const diffColumns: DataTableColumn<DiffRow>[] = [
    {
      title: '类型',
      dataIndex: 'kind',
      width: 80,
      render: (_, record) => (
        <StatusBadge tone={record.kind === '新增' ? 'success' : record.kind === '删除' ? 'error' : 'warning'}>
          {record.kind}
        </StatusBadge>
      ),
    },
    { title: '品名 / 标准', dataIndex: 'product', width: 180 },
    { title: '客户', dataIndex: 'customer', width: 130 },
    { title: '变更项', dataIndex: 'field', width: 100 },
    { title: '原版本', dataIndex: 'before', width: 160, className: 'tabular-nums' },
    { title: '当前版本', dataIndex: 'after', width: 160, className: 'tabular-nums' },
  ]

  return (
    <Modal
      title={
        <Space>
          <span>版本历史</span>
          {canRevise && (
            <Button size="small" type="primary" loading={revising} onClick={() => void handleRevise()}>
              滚动更新（生成 v{(latest?.version ?? 1) + 1}）
            </Button>
          )}
        </Space>
      }
      open={open}
      onCancel={onCancel}
      footer={<Button onClick={onCancel}>关闭</Button>}
      width={980}
      destroyOnHidden
    >
      <div className="flex flex-col gap-3">
        <Alert
          type="info"
          showIcon
          message="滚动更新会基于最新版本生成下一版本草稿（计划编号不变、版本号 +1），新版本批准后旧版本自动置为「已替代」，历史版本可随时查看与对比。"
        />
        <DataTable<Head>
          tableId="production-sales-plan-versions"
          rowKey="id"
          loading={isLoading}
          columns={versionColumns}
          dataSource={versions}
          pagination={false}
          showTools={false}
          sortMode="server"
          columnFilterMode="manual"
        />
        {compareId && (
          <div className="flex flex-col gap-2">
            <Typography.Text strong>版本对比</Typography.Text>
            {diffLoading ? (
              <Typography.Text type="secondary">对比计算中…</Typography.Text>
            ) : diffRows.length === 0 ? (
              <Typography.Text type="secondary">两版本明细与汇总手工列无差异</Typography.Text>
            ) : (
              <DataTable<DiffRow>
                tableId="production-sales-plan-version-diff"
                rowKey="key"
                columns={diffColumns}
                dataSource={diffRows}
                pagination={false}
                showTools={false}
                sortMode="server"
                columnFilterMode="manual"
                scroll={{ y: 260 }}
              />
            )}
          </div>
        )}
      </div>
    </Modal>
  )
}
