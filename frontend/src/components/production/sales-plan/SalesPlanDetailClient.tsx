'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { Alert, Button, Space, Table, Tabs, type TableColumnsType } from 'antd'
import { CheckOutlined, ImportOutlined, PlusOutlined, SendOutlined } from '@ant-design/icons'
import { useQuery } from '@tanstack/react-query'
import { PageContainer, PageHeader, StatusBadge } from '@/components/ui'
import { UserLabel } from '@/components/common/UserAvatar'
import { useAppError } from '@/components/common/AppErrorProvider'
import { usePermission } from '@/hooks/usePermission'
import { useListRefresh } from '@/hooks/useListRefresh'
import { queryKeys } from '@/lib/query/keys'
import { PERM } from '@/lib/permissions/codes'
import { formatYearMonth } from '@/lib/production/plan-format'
import {
  PRODUCT_STANDARD,
  SALES_DELIVERY_STATUS,
  SALES_PLAN_STATUS,
  productionStatusMeta,
} from '@/lib/production/status-map'
import {
  fetchSalesLines,
  fetchSalesPlanHead,
  fetchSalesSummaries,
  fetchSalesValidation,
} from '@/lib/api/client/production'
import {
  approveSalesPlan,
  deleteSalesLine,
  submitSalesPlan,
} from '@/actions/production'
import type { components } from '@/types/generated/schema'
import { SalesValidationPanel } from './SalesValidationPanel'
import { SalesLineModal } from './SalesLineModal'
import { SalesSummaryTable } from './SalesSummaryTable'
import { SalesSummaryModal } from './SalesSummaryModal'
import { SalesDeliveryPanel } from './SalesDeliveryPanel'
import { SalesPendingPanel } from './SalesPendingPanel'
import { SalesGapPanel } from './SalesGapPanel'
import { SalesImportModal } from './SalesImportModal'
import { SalesAnalyticsPanel } from './SalesAnalyticsPanel'

type SalesSchemas = components['schemas']
type SalesLine = SalesSchemas['SalesLineResponse']

const EDITABLE_STATUSES = new Set(['draft', 'submitted'])

export function SalesPlanDetailClient({ planId }: { planId: string }) {
  const { message, modal } = useAppError()
  const invalidateKeys = useListRefresh()
  const { can } = usePermission()

  const [tab, setTab] = useState('lines')
  const [lineModal, setLineModal] = useState<{ open: boolean; line: SalesLine | null }>({ open: false, line: null })
  const [summaryModal, setSummaryModal] = useState<{ open: boolean; row: SalesSchemas['SalesSummaryRow'] | null }>({
    open: false,
    row: null,
  })
  const [importOpen, setImportOpen] = useState(false)

  const { data: head } = useQuery({
    queryKey: queryKeys.salesPlanHead(planId),
    queryFn: () => fetchSalesPlanHead(planId),
  })
  const { data: lines = [], isLoading: linesLoading } = useQuery({
    queryKey: queryKeys.salesLines(planId),
    queryFn: () => fetchSalesLines(planId),
  })
  const { data: summary, isLoading: summaryLoading } = useQuery({
    queryKey: queryKeys.salesSummaries(planId),
    queryFn: () => fetchSalesSummaries(planId),
  })
  const { data: validation, isFetching: validationLoading } = useQuery({
    queryKey: queryKeys.salesValidation(planId),
    queryFn: () => fetchSalesValidation(planId),
  })

  const status = head?.status ?? 'draft'
  const editable = EDITABLE_STATUSES.has(status)
  const approved = status === 'approved'
  const notSuperseded = status !== 'superseded'

  const refreshAll = async () => {
    const keys = [
      queryKeys.salesPlanHead(planId),
      queryKeys.salesLines(planId),
      queryKeys.salesSummaries(planId),
      queryKeys.salesValidation(planId),
      queryKeys.salesPendingDeliveries(planId),
      queryKeys.salesOverdueDeliveries(planId),
      queryKeys.salesGaps(planId),
    ]
    if (head?.plan_month) {
      keys.push(queryKeys.salesAnalytics(head.plan_month))
    }
    await invalidateKeys(keys)
  }

  const handleTransition = (action: 'submit' | 'approve') => {
    const label = action === 'submit' ? '提交' : '批准'
    modal.confirm({
      title: `确认${label}？`,
      content: action === 'submit' ? '提交后仍可继续编辑，批准后结构字段锁定。' : '批准后明细的产品/客户/业务员/计划数量不可修改。',
      onOk: async () => {
        try {
          const response = action === 'submit' ? await submitSalesPlan(planId) : await approveSalesPlan(planId)
          if (response.code === 200) {
            message.success(`${label}成功`)
            await refreshAll()
          } else {
            message.error(response.message || `${label}失败`)
          }
        } catch (error) {
          message.error(error instanceof Error ? error.message : `${label}失败`)
        }
      },
    })
  }

  const handleDeleteLine = (line: SalesLine) => {
    modal.confirm({
      title: '确认删除明细',
      content: `将删除「${line.product_name} / ${line.standard} / ${line.customer_name}」明细，并自动重算汇总。`,
      okText: '删除',
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          const response = await deleteSalesLine(line.id)
          if (response.code === 200) {
            message.success('已删除')
            await refreshAll()
          } else {
            message.error(response.message || '删除失败')
          }
        } catch (error) {
          message.error(error instanceof Error ? error.message : '删除失败')
        }
      },
    })
  }

  const lineColumns: TableColumnsType<SalesLine> = [
    {
      title: '品名 / 标准',
      key: 'product',
      width: 200,
      fixed: 'left',
      render: (_, record) => (
        <div>
          <div className="font-medium">{record.product_name}</div>
          <div className="text-[12px] text-[var(--text-tertiary)]">
            {productionStatusMeta(PRODUCT_STANDARD, record.standard).label}
          </div>
        </div>
      ),
    },
    {
      title: '客户',
      dataIndex: 'customer_name',
      width: 180,
      render: (_, record) => record.customer_name,
    },
    {
      title: '计划数量(KG)',
      dataIndex: 'planned_qty_kg',
      width: 140,
      align: 'right',
      render: (_, record) => (
        <span className="font-medium">
          {Number(record.planned_qty_kg).toLocaleString('zh-CN', { minimumFractionDigits: 2 })}
        </span>
      ),
    },
    {
      title: '业务员',
      dataIndex: 'salesperson_name',
      width: 130,
      render: (_, record) => <UserLabel name={record.salesperson_name} />,
    },
    {
      title: '交期',
      dataIndex: 'delivery_date',
      width: 120,
      render: (_, record) => record.delivery_date || '待排产',
    },
    {
      title: '交期状态',
      dataIndex: 'delivery_status',
      width: 110,
      render: (_, record) => {
        const meta = productionStatusMeta(SALES_DELIVERY_STATUS, record.delivery_status)
        return <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
      },
    },
    {
      title: '已发(KG)',
      dataIndex: 'delivered_qty_kg',
      width: 120,
      align: 'right',
      render: (_, record) => Number(record.delivered_qty_kg).toLocaleString('zh-CN', { minimumFractionDigits: 2 }),
    },
    {
      title: '批次号',
      dataIndex: 'batch_ref',
      width: 130,
      render: (_, record) => record.batch_ref || '—',
    },
    {
      title: '操作',
      key: 'action',
      width: 130,
      fixed: 'right',
      render: (_, record) => (
        <Space size="small">
          {notSuperseded && can(PERM.salesLinesUpdate) && (
            <Button
              type="link"
              size="small"
              onClick={() => setLineModal({ open: true, line: record })}
            >
              编辑
            </Button>
          )}
          {editable && can(PERM.salesLinesDelete) && (
            <Button type="link" size="small" danger onClick={() => handleDeleteLine(record)}>
              删除
            </Button>
          )}
        </Space>
      ),
    },
  ]

  const statusMeta = productionStatusMeta(SALES_PLAN_STATUS, status)

  const tabItems = useMemo(
    () => [
      {
        key: 'lines',
        label: `明细（${lines.length}）`,
        children: (
          <div className="flex flex-col gap-3">
            {editable && can(PERM.salesLinesCreate) && (
              <div>
                <Button
                  type="primary"
                  icon={<PlusOutlined />}
                  onClick={() => setLineModal({ open: true, line: null })}
                >
                  新增明细
                </Button>
              </div>
            )}
            <Table<SalesLine>
              rowKey="id"
              size="small"
              loading={linesLoading}
              columns={lineColumns}
              dataSource={lines}
              pagination={false}
              scroll={{ x: 1300 }}
            />
          </div>
        ),
      },
      {
        key: 'summaries',
        label: '汇总',
        children: (
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2">
              {editable && can(PERM.salesSummariesCreate) && (
                <Button
                  icon={<PlusOutlined />}
                  onClick={() => setSummaryModal({ open: true, row: null })}
                >
                  新增空白行
                </Button>
              )}
              <span className="text-[12px] text-[var(--text-tertiary)]">
                可供销售 = 结账库存 + 本月产能（公式生成不可覆盖；结账库存取库存快照、产能取同月已批准/执行中生产计划量产下达量，均为只读）；销量默认等于明细合计，可手工覆盖并需填写差异说明
              </span>
            </div>
            <SalesSummaryTable
              summary={summary}
              loading={summaryLoading}
              canEdit={notSuperseded && can(PERM.salesSummariesUpdate)}
              onEdit={(row) => setSummaryModal({ open: true, row })}
            />
          </div>
        ),
      },
      {
        key: 'delivery',
        label: '交期',
        children: (
          <SalesDeliveryPanel
            lines={lines}
            loading={linesLoading}
            canEdit={notSuperseded && can(PERM.salesDeliveriesUpdate)}
            onChanged={() => void refreshAll()}
            onError={(msg) => message.error(msg)}
          />
        ),
      },
      {
        key: 'pending',
        label: '催办',
        children: <SalesPendingPanel planId={planId} />,
      },
      {
        key: 'gaps',
        label: '缺口清单',
        children: (
          <SalesGapPanel
            planId={planId}
            canPush={notSuperseded && can(PERM.salesGapsUpdate)}
            onChanged={() => void refreshAll()}
            onError={(msg) => message.error(msg)}
          />
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lines, summary, summaryLoading, linesLoading, editable, notSuperseded, planId, can],
  )

  return (
    <PageContainer variant="full">
      <PageHeader
        title={`销售计划 ${head?.plan_no ?? ''}`}
        subtitle={`${formatYearMonth(head?.plan_month)} · 全表单位 KG、两位小数`}
        breadcrumbs={[
          { label: '生产管理' },
          { label: '销售计划', href: '/production/sales-plan' },
          { label: head?.plan_no ?? '详情' },
        ]}
        actions={
          <Space size="small">
            <StatusBadge tone={statusMeta.tone}>{statusMeta.label}</StatusBadge>
            {status === 'draft' && can(PERM.salesPlansSubmit) && (
              <Button type="link" size="small" icon={<SendOutlined />} onClick={() => handleTransition('submit')}>
                提交
              </Button>
            )}
            {status === 'submitted' && can(PERM.salesPlansApprove) && (
              <Button type="link" size="small" icon={<CheckOutlined />} onClick={() => handleTransition('approve')}>
                批准
              </Button>
            )}
            {can(PERM.salesPlansExport) && (
              <Button
                size="small"
                onClick={() => window.open(`/api/v1/production/sales-plans/${planId}/export`)}
              >
                导出
              </Button>
            )}
            {can(PERM.salesImportsCreate) && (
              <Button size="small" icon={<ImportOutlined />} onClick={() => setImportOpen(true)}>
                导入
              </Button>
            )}
            <Link href="/production/sales-plan" className="text-[13px] text-[var(--brand-primary)] hover:underline">
              返回列表
            </Link>
          </Space>
        }
      />

      {approved && (
        <Alert
          type="info"
          showIcon
          message="计划已批准：明细的产品/客户/业务员/计划数量已锁定，交期、已发数量与汇总手工列仍可维护。"
        />
      )}

      <SalesValidationPanel validation={validation} loading={validationLoading} />

      {head?.plan_month && can(PERM.planAnalyticsRead) && (
        <SalesAnalyticsPanel planMonth={head.plan_month} />
      )}

      <Tabs activeKey={tab} onChange={setTab} items={tabItems} />

      <SalesLineModal
        open={lineModal.open}
        planId={planId}
        line={lineModal.line}
        lockedStructural={approved}
        onCancel={() => setLineModal({ open: false, line: null })}
        onSaved={() => {
          setLineModal({ open: false, line: null })
          message.success('已保存')
          void refreshAll()
        }}
        onError={(msg) => message.error(msg)}
      />

      <SalesSummaryModal
        open={summaryModal.open}
        planId={planId}
        row={summaryModal.row}
        onCancel={() => setSummaryModal({ open: false, row: null })}
        onSaved={() => {
          setSummaryModal({ open: false, row: null })
          message.success('已保存')
          void refreshAll()
        }}
        onError={(msg) => message.error(msg)}
      />

      <SalesImportModal
        open={importOpen}
        planId={planId}
        planMonth={head?.plan_month}
        canDownloadTemplate={can(PERM.salesImportsRead)}
        onCancel={() => setImportOpen(false)}
        onChanged={() => void refreshAll()}
      />
    </PageContainer>
  )
}
