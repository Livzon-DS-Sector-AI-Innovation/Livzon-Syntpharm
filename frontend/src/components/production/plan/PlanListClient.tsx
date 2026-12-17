'use client'

import { useMemo, useRef, useState, type ChangeEvent as ReactChangeEvent } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Button, Space } from 'antd'
import {
  CheckOutlined,
  DeleteOutlined,
  EditOutlined,
  ImportOutlined,
  PlusOutlined,
  SendOutlined,
  SolutionOutlined,
} from '@ant-design/icons'
import { useQuery } from '@tanstack/react-query'
import { DataTable, PageContainer, PageHeader, StatusBadge, type DataTableColumn } from '@/components/ui'
import { UserLabel } from '@/components/common/UserAvatar'
import { useAppError } from '@/components/common/AppErrorProvider'
import { usePermission } from '@/hooks/usePermission'
import { useListRefresh } from '@/hooks/useListRefresh'
import { useUrlFilterState } from '@/hooks/useUrlFilterState'
import { queryKeys } from '@/lib/query/keys'
import { formatError } from '@/lib/errors'
import { unwrapPaginated } from '@/lib/api/envelope'
import { PERM } from '@/lib/permissions/codes'
import { PLAN_STATUS, productionStatusMeta, statusFilterOptions } from '@/lib/production/status-map'
import type { PlanStatus as PlanQueryStatus } from '@/types/production'
import { formatPeriod, formatYearMonth } from '@/lib/production/plan-format'
import { getPlans, createPlan, updatePlan, deletePlan } from '@/actions/production'
import {
  approveProductionPlan,
  commitPlanImport,
  inspectPlanImport,
  reviewProductionPlan,
  submitProductionPlan,
} from '@/actions/production'
import type { components } from '@/types/generated/schema'
import { PlanListModal } from './PlanListModal'

type PlanHead = components['schemas']['PlanHeadResponse']
type PlanImportInspect = components['schemas']['PlanImportInspectResponse']

const LOCKED_STATUSES = new Set(['approved', 'executing', 'completed', 'superseded', 'cancelled'])

export function PlanListClient() {
  const router = useRouter()
  const { message, modal } = useAppError()
  const invalidateKeys = useListRefresh()
  const { can } = usePermission()
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const [modalOpen, setModalOpen] = useState(false)
  const [editingPlan, setEditingPlan] = useState<PlanHead | null>(null)
  const [importFile, setImportFile] = useState<File | null>(null)
  const [importInspect, setImportInspect] = useState<PlanImportInspect | null>(null)
  const [importBusy, setImportBusy] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)

  const [filters, setFilters, resetFilters] = useUrlFilterState<{
    plan_month: string | undefined
    status: string | undefined
  }>({
    defaults: { plan_month: undefined, status: undefined },
  })

  const monthOptions = useMemo(() => {
    const base = new Date()
    return Array.from({ length: 12 }, (_, index) => {
      const date = new Date(base.getFullYear(), base.getMonth() - index, 1)
      const value = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
      return { value, label: formatYearMonth(value) }
    })
  }, [])

  const { data: plansData, isLoading: loading } = useQuery({
    queryKey: queryKeys.productionPlans({
      page,
      page_size: pageSize,
      status: filters.status,
      plan_month: filters.plan_month,
    }),
    queryFn: () =>
      getPlans({
        page,
        page_size: pageSize,
        status: filters.status as PlanQueryStatus | undefined,
        plan_month: filters.plan_month,
      }).then((response) => unwrapPaginated<PlanHead>(response)),
  })

  const plans = plansData?.items ?? []
  const planTotal = plansData?.total ?? 0

  const handleFilterChange = (key: string, value: unknown) => {
    const next = (value as string) || undefined
    if (key === 'status') setFilters({ status: next })
    else if (key === 'plan_month') setFilters({ plan_month: next })
    setPage(1)
  }

  const handleSubmit = async (payload: components['schemas']['PlanHeadCreate']) => {
    setSubmitting(true)
    try {
      const response = editingPlan ? await updatePlan(editingPlan.id, payload) : await createPlan(payload)
      if (response.code !== 200) {
        message.error(formatError({ message: response.message }, '保存失败'))
        return
      }
      if (!editingPlan && importFile) {
        const created = response.data as unknown as PlanHead
        const formData = new FormData()
        formData.append('file', importFile)
        formData.append('replace', 'false')
        const importResponse = await commitPlanImport(created.id, formData)
        await invalidateKeys([queryKeys.productionPlans()])
        if (importResponse.code !== 200) {
          message.error(`计划已创建，但导入失败：${importResponse.message || '导入失败'}`)
          setModalOpen(false)
          setImportFile(null)
          setImportInspect(null)
          return
        }
        const result = importResponse.data as unknown as {
          written_cells?: number
          written_notes?: number
          written_events?: number
          created_lines?: number
          created_workshops?: number
          created_steps?: number
          created_batch_sizes?: number
          created_products?: number
        }
        const createdMaster = [
          result.created_workshops ? `车间 ${result.created_workshops}` : '',
          result.created_steps ? `工序 ${result.created_steps}` : '',
          result.created_batch_sizes ? `批量配置 ${result.created_batch_sizes}` : '',
        ]
          .filter(Boolean)
          .join(' / ')
        message.success(
          `导入计划成功：批数 ${result.written_cells ?? 0} 格 / 备注 ${result.written_notes ?? 0} 条 / 事件 ${
            result.written_events ?? 0
          } 个 / 新增行 ${result.created_lines ?? 0} 行${createdMaster ? ` / 自动新增 ${createdMaster}` : ''}`,
        )
        setModalOpen(false)
        setImportFile(null)
        setImportInspect(null)
        router.push(`/production/plan/${created.id}`)
        return
      }
      message.success(
        editingPlan ? '更新成功' : payload.copy_from_previous ? '创建成功，已参考上月锁定计划复制行结构' : '创建成功',
      )
      setModalOpen(false)
      await invalidateKeys([queryKeys.productionPlans()])
    } catch (error) {
      message.error(formatError(error, '保存失败'))
    } finally {
      setSubmitting(false)
    }
  }

  const handleImportFileChange = async (event: ReactChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || importBusy) return
    setImportBusy(true)
    try {
      const formData = new FormData()
      formData.append('file', file)
      const response = await inspectPlanImport(formData)
      if (response.code !== 200) {
        message.error(formatError({ message: response.message }, '解析失败'))
        return
      }
      const inspect = response.data as unknown as PlanImportInspect
      setEditingPlan(null)
      setImportFile(file)
      setImportInspect(inspect)
      setModalOpen(true)
    } catch (error) {
      message.error(formatError(error, '解析失败'))
    } finally {
      setImportBusy(false)
    }
  }

  const closeModal = () => {
    setModalOpen(false)
    setEditingPlan(null)
    setImportFile(null)
    setImportInspect(null)
  }

  const handleTransition = (plan: PlanHead, action: 'submit' | 'review' | 'approve') => {
    const labels = { submit: '提交', review: '审核', approve: '批准并锁定' }
    modal.confirm({
      title: `确认${labels[action]}？`,
      content:
        action === 'approve' ? '批准后计划将锁定，此后的改动必须走变更单。' : `计划 ${plan.plan_no} 将进入下一状态。`,
      onOk: async () => {
        try {
          const response =
            action === 'submit'
              ? await submitProductionPlan(plan.id)
              : action === 'review'
                ? await reviewProductionPlan(plan.id)
                : await approveProductionPlan(plan.id)
          if (response.code === 200) {
            message.success(`${labels[action]}成功`)
            await invalidateKeys([queryKeys.productionPlans()])
          } else {
            message.error(formatError({ message: response.message }, `${labels[action]}失败`))
          }
        } catch (error) {
          message.error(formatError(error, `${labels[action]}失败`))
        }
      },
    })
  }

  const handleDelete = (plan: PlanHead) => {
    modal.confirm({
      title: '确认删除',
      content: `确定删除计划 ${plan.plan_no} 吗？`,
      onOk: async () => {
        const response = await deletePlan(plan.id)
        if (response.code === 200) {
          message.success('删除成功')
          await invalidateKeys([queryKeys.productionPlans()])
        } else {
          message.error(formatError({ message: response.message }, '删除失败'))
        }
      },
    })
  }

  const columns: DataTableColumn<PlanHead>[] = [
    {
      title: '计划名称 / 计划编号',
      dataIndex: 'plan_no',
      key: 'plan_no',
      width: 240,
      render: (_, record) => (
        <div>
          <Link
            href={`/production/plan/${record.id}`}
            className="font-medium text-[var(--brand-primary)] hover:underline"
          >
            {record.plan_name || record.plan_no}
          </Link>
          <div className="font-mono text-[length:var(--fs-caption)] text-[var(--text-tertiary)]">{record.plan_no}</div>
        </div>
      ),
    },
    {
      title: '计划月份',
      dataIndex: 'plan_month',
      key: 'plan_month',
      width: 120,
      render: (_, record) => formatYearMonth(record.plan_month ?? record.period_start),
    },
    {
      title: '周期',
      key: 'period',
      width: 200,
      render: (_, record) => formatPeriod(record.period_start, record.period_end),
      mono: true,
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 120,
      render: (_, record) => {
        const meta = productionStatusMeta(PLAN_STATUS, record.status)
        return (
          <Space size={4}>
            <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
            {record.is_locked && (
              <span className="rounded-[4px] border border-[var(--color-hairline)] px-1 text-[length:var(--fs-caption)] text-[var(--text-tertiary)]">
                已锁定
              </span>
            )}
          </Space>
        )
      },
    },
    {
      title: '版本',
      dataIndex: 'version',
      key: 'version',
      width: 70,
      align: 'right',
      render: (_, record) => `v${record.version ?? 1}`,
    },
    {
      title: '制表人',
      dataIndex: 'prepared_by_name',
      key: 'prepared_by_name',
      width: 140,
      render: (_, record) => <UserLabel name={record.prepared_by_name} />,
    },
    {
      title: '批准人',
      dataIndex: 'approved_by_name',
      key: 'approved_by_name',
      width: 140,
      render: (_, record) => <UserLabel name={record.approved_by_name} />,
    },
    {
      title: '操作',
      key: 'action',
      width: 320,
      render: (_, record) => (
        <Space size="small" wrap align="center">
          {record.status === 'draft' && can(PERM.plansSubmit) && (
            <Button type="link" size="small" icon={<SendOutlined />} onClick={() => handleTransition(record, 'submit')}>
              提交
            </Button>
          )}
          {record.status === 'submitted' && can(PERM.plansReview) && (
            <Button
              type="link"
              size="small"
              icon={<SolutionOutlined />}
              onClick={() => handleTransition(record, 'review')}
            >
              审核
            </Button>
          )}
          {record.status === 'reviewed' && can(PERM.plansApprove) && (
            <Button
              type="link"
              size="small"
              icon={<CheckOutlined />}
              onClick={() => handleTransition(record, 'approve')}
            >
              批准
            </Button>
          )}
          {!record.is_locked && !LOCKED_STATUSES.has(record.status) && can(PERM.plansUpdate) && (
            <Button
              type="link"
              size="small"
              icon={<EditOutlined />}
              href={`/production/plan/${record.id}`}
            >
              编辑
            </Button>
          )}
          {record.status === 'draft' && can(PERM.plansDelete) && (
            <Button type="link" size="small" danger icon={<DeleteOutlined />} onClick={() => handleDelete(record)}>
              删除
            </Button>
          )}
        </Space>
      ),
    },
  ]

  return (
    <PageContainer variant="list">
      <PageHeader title="生产计划" />

      <DataTable<PlanHead>
        tableId="production-plans"
        columns={columns}
        dataSource={plans}
        rowKey="id"
        loading={loading}
        serverSide
        toolbarExtra={
          can(PERM.plansCreate) ? (
            <Space>
              <Button
                type="primary"
                icon={<PlusOutlined />}
                onClick={() => {
                  setEditingPlan(null)
                  setImportFile(null)
                  setImportInspect(null)
                  setModalOpen(true)
                }}
              >
                新建计划
              </Button>
              {can(PERM.plansImport) && (
                <Button
                  icon={<ImportOutlined />}
                  loading={importBusy}
                  onClick={() => fileInputRef.current?.click()}
                >
                  导入计划
                </Button>
              )}
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xlsm"
                className="hidden"
                onChange={(event) => void handleImportFileChange(event)}
              />
            </Space>
          ) : null
        }
        filters={[
          { key: 'plan_month', label: '计划月份', type: 'select', options: monthOptions },
          { key: 'status', label: '状态', type: 'select', options: statusFilterOptions(PLAN_STATUS) },
        ]}
        filterValues={filters}
        onFilterChange={handleFilterChange}
        onResetFilters={() => {
          resetFilters()
          setPage(1)
        }}
        pagination={{
          current: page,
          pageSize,
          total: planTotal,
          showQuickJumper: true,
          onChange: (nextPage, nextPageSize) => {
            setPage(nextPage)
            setPageSize(nextPageSize)
          },
        }}
      />

      <PlanListModal
        open={modalOpen}
        plan={editingPlan}
        inspect={importInspect}
        importFileName={importFile?.name ?? null}
        submitting={submitting}
        onCancel={closeModal}
        onSubmit={handleSubmit}
      />
    </PageContainer>
  )
}
