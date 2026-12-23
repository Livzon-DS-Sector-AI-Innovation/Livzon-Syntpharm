'use client'

import { useCallback, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Alert, Button, Space, Tabs } from 'antd'
import { ArrowLeftOutlined, CheckOutlined, ImportOutlined, PlusOutlined, SendOutlined } from '@ant-design/icons'
import { useQuery } from '@tanstack/react-query'
import { DataTable, FieldHint, PageContainer, PageHeader, StatusBadge, type DataTableColumn } from '@/components/ui'
import { UserLabel } from '@/components/common/UserAvatar'
import { useAppError } from '@/components/common/AppErrorProvider'
import { usePermission } from '@/hooks/usePermission'
import { useListRefresh } from '@/hooks/useListRefresh'
import { queryKeys } from '@/lib/query/keys'
import { formatError } from '@/lib/errors'
import { PERM } from '@/lib/permissions/codes'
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
  updateSalesPlan,
} from '@/actions/production'
import type { components } from '@/types/generated/schema'
import { SalesValidationPanel } from './SalesValidationPanel'
import { SalesPlanInfoPanel } from './SalesPlanInfoPanel'
import { SalesPlanStatusPanel } from './SalesPlanStatusPanel'
import { SalesLineModal } from './SalesLineModal'
import { SalesSummaryTable } from './SalesSummaryTable'
import { SalesSummaryModal } from './SalesSummaryModal'
import { SalesDeliveryPanel } from './SalesDeliveryPanel'
import { SalesPendingPanel } from './SalesPendingPanel'
import { SalesGapPanel } from './SalesGapPanel'
import { SalesImportModal } from './SalesImportModal'
import { SalesAnalyticsPanel } from './SalesAnalyticsPanel'
import { SalesVersionModal } from './SalesVersionModal'
import { SalesStockSnapshotModal } from './SalesStockSnapshotModal'

type SalesSchemas = components['schemas']
type SalesLine = SalesSchemas['SalesLineResponse']

const EDITABLE_STATUSES = new Set(['draft', 'submitted'])

export function SalesPlanDetailClient({ planId }: { planId: string }) {
  const router = useRouter()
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
  const [versionOpen, setVersionOpen] = useState(false)
  const [snapshotOpen, setSnapshotOpen] = useState(false)
  const [editingHead, setEditingHead] = useState(false)
  const [headSaving, setHeadSaving] = useState(false)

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
  const planMonth = head?.plan_month

  const refreshAll = useCallback(async () => {
    const keys = [
      queryKeys.salesPlanHead(planId),
      queryKeys.salesLines(planId),
      queryKeys.salesSummaries(planId),
      queryKeys.salesValidation(planId),
      queryKeys.salesPendingDeliveries(planId),
      queryKeys.salesOverdueDeliveries(planId),
      queryKeys.salesGaps(planId),
      queryKeys.salesVersions(planId),
      queryKeys.salesStockSnapshots(planMonth),
    ]
    if (planMonth) {
      keys.push(queryKeys.salesAnalytics(planMonth))
    }
    await invalidateKeys(keys)
  }, [invalidateKeys, planId, planMonth])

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

  const handleHeadSubmit = async (payload: SalesSchemas['SalesPlanHeadUpdate']) => {
    setHeadSaving(true)
    try {
      const response = await updateSalesPlan(planId, payload)
      if (response.code === 200) {
        message.success('已保存')
        setEditingHead(false)
        await refreshAll()
      } else {
        message.error(formatError({ message: response.message }, '保存失败'))
      }
    } catch (error) {
      message.error(formatError(error, '保存失败'))
    } finally {
      setHeadSaving(false)
    }
  }

  const handleDeleteLine = useCallback((line: SalesLine) => {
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
  }, [modal, message, refreshAll])

  const lineColumns = useMemo<DataTableColumn<SalesLine>[]>(
    () => [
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
      render: (_, record) => Number(record.delivered_qty_kg).toLocaleString('zh-CN', { minimumFractionDigits: 2 }),
    },
    {
      title: '批次号',
      dataIndex: 'batch_ref',
      width: 130,
      render: (_, record) => record.batch_ref || '—',
    },
    {
      title: '备注',
      dataIndex: 'remark',
      width: 160,
      render: (_, record) => record.remark || '—',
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
    ],
    [notSuperseded, editable, can, handleDeleteLine],
  )

  const statusMeta = productionStatusMeta(SALES_PLAN_STATUS, status)

  const tabItems = useMemo(
    () => [
      {
        key: 'lines',
        label: `明细（${lines.length}）`,
        children: (
          <DataTable<SalesLine>
            tableId="production-sales-plan-lines"
            rowKey="id"
            loading={linesLoading}
            columns={lineColumns}
            dataSource={lines}
            showTools={false}
            sortMode="server"
            columnFilterMode="manual"
            scroll={{ x: 1300 }}
            toolbarExtra={
              editable && can(PERM.salesLinesCreate) ? (
                <Button
                  type="primary"
                  icon={<PlusOutlined />}
                  onClick={() => setLineModal({ open: true, line: null })}
                >
                  新增明细
                </Button>
              ) : null
            }
          />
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
              <FieldHint>可供销售 = 结账库存 + 本月产能；销量默认等于明细合计，可覆盖并需填差异说明</FieldHint>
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
    [
      lines,
      summary,
      summaryLoading,
      linesLoading,
      editable,
      notSuperseded,
      planId,
      can,
      lineColumns,
      refreshAll,
      message,
    ],
  )

  return (
    <PageContainer variant="detail">
      <PageHeader
        title={`销售计划 ${head?.plan_no ?? ''}`}
        badge={<StatusBadge tone={statusMeta.tone}>{statusMeta.label}</StatusBadge>}
        breadcrumbs={[
          { label: '生产管理' },
          { label: '销售计划', href: '/production/sales-plan' },
          { label: head?.plan_no ?? '详情' },
        ]}
        actions={
          <Space size="small" wrap>
            {status === 'draft' && can(PERM.salesPlansSubmit) && (
              <Button icon={<SendOutlined />} onClick={() => handleTransition('submit')}>
                提交
              </Button>
            )}
            {status === 'submitted' && can(PERM.salesPlansApprove) && (
              <Button icon={<CheckOutlined />} onClick={() => handleTransition('approve')}>
                批准
              </Button>
            )}
            {can(PERM.salesPlansRead) && (
              <Button onClick={() => setVersionOpen(true)}>版本历史</Button>
            )}
            {can(PERM.stockSnapshotsRead) && (
              <Button onClick={() => setSnapshotOpen(true)}>库存快照</Button>
            )}
            {can(PERM.salesPlansExport) && (
              <Button onClick={() => window.open(`/api/v1/production/sales-plans/${planId}/export`)}>导出</Button>
            )}
            {can(PERM.salesImportsCreate) && (
              <Button icon={<ImportOutlined />} onClick={() => setImportOpen(true)}>
                导入
              </Button>
            )}
            <Link href="/production/sales-plan">
              <Button icon={<ArrowLeftOutlined />}>返回列表</Button>
            </Link>
          </Space>
        }
      />

      <SalesPlanInfoPanel
        plan={head}
        canEdit={editable && can(PERM.salesPlansUpdate)}
        editing={editingHead}
        saving={headSaving}
        onEdit={() => setEditingHead(true)}
        onCancel={() => setEditingHead(false)}
        onSubmit={(payload) => void handleHeadSubmit(payload)}
      />

      {approved && (
        <Alert
          type="info"
          showIcon
          message="计划已批准：明细的产品/客户/业务员/计划数量已锁定，交期、已发数量与汇总手工列仍可维护。"
        />
      )}

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-4 lg:col-span-2">
          <SalesValidationPanel validation={validation} loading={validationLoading} />
          <Tabs activeKey={tab} onChange={setTab} items={tabItems} />
          {head?.plan_month && can(PERM.planAnalyticsRead) && (
            <SalesAnalyticsPanel planMonth={head.plan_month} />
          )}
        </div>
        <aside className="min-w-0 lg:col-span-1">
          <SalesPlanStatusPanel plan={head} />
        </aside>
      </div>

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

      <SalesVersionModal
        open={versionOpen}
        planId={planId}
        onCancel={() => setVersionOpen(false)}
        onRevised={(newPlanId) => {
          setVersionOpen(false)
          message.success('已生成新版本草稿')
          router.push(`/production/sales-plan/${newPlanId}`)
        }}
        onError={(msg) => message.error(msg)}
      />

      <SalesStockSnapshotModal
        open={snapshotOpen}
        planId={planId}
        planMonth={head?.plan_month}
        onCancel={() => setSnapshotOpen(false)}
        onChanged={() => void refreshAll()}
        onError={(msg) => message.error(msg)}
      />
    </PageContainer>
  )
}
