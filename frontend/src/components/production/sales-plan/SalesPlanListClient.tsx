'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { Button, Space } from 'antd'
import {
  CheckOutlined,
  DeleteOutlined,
  EditOutlined,
  PlusOutlined,
  SendOutlined,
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
import { SALES_PLAN_STATUS, productionStatusMeta, statusFilterOptions } from '@/lib/production/status-map'
import { formatYearMonth } from '@/lib/production/plan-format'
import {
  getSalesPlans,
  createSalesPlan,
  updateSalesPlan,
  deleteSalesPlan,
  submitSalesPlan,
  approveSalesPlan,
} from '@/actions/production'
import type { SalesPlanStatus } from '@/types/production'
import type { components } from '@/types/generated/schema'
import { SalesPlanListModal } from './SalesPlanListModal'

type SalesHead = components['schemas']['SalesPlanHeadResponse']

export function SalesPlanListClient() {
  const { message, modal } = useAppError()
  const invalidateKeys = useListRefresh()
  const { can } = usePermission()

  const [modalOpen, setModalOpen] = useState(false)
  const [editingPlan, setEditingPlan] = useState<SalesHead | null>(null)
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
    queryKey: queryKeys.salesPlans({
      page,
      page_size: pageSize,
      status: filters.status,
      plan_month: filters.plan_month,
    }),
    queryFn: () =>
      getSalesPlans({
        page,
        page_size: pageSize,
        status: filters.status as SalesPlanStatus | undefined,
        plan_month: filters.plan_month,
      }).then((response) => unwrapPaginated<SalesHead>(response)),
  })

  const plans = plansData?.items ?? []
  const planTotal = plansData?.total ?? 0

  const handleFilterChange = (key: string, value: unknown) => {
    const next = (value as string) || undefined
    if (key === 'status') setFilters({ status: next })
    else if (key === 'plan_month') setFilters({ plan_month: next })
    setPage(1)
  }

  const handleSubmit = async (payload: components['schemas']['SalesPlanHeadCreate']) => {
    setSubmitting(true)
    try {
      const response = editingPlan ? await updateSalesPlan(editingPlan.id, payload) : await createSalesPlan(payload)
      if (response.code === 200) {
        message.success(editingPlan ? '更新成功' : '创建成功')
        setModalOpen(false)
        await invalidateKeys([queryKeys.salesPlans()])
      } else {
        message.error(formatError({ message: response.message }, '保存失败'))
      }
    } catch (error) {
      message.error(formatError(error, '保存失败'))
    } finally {
      setSubmitting(false)
    }
  }

  const handleTransition = (plan: SalesHead, action: 'submit' | 'approve') => {
    const labels = { submit: '提交', approve: '批准' }
    modal.confirm({
      title: `确认${labels[action]}？`,
      content:
        action === 'approve'
          ? '批准后明细的产品/客户/业务员/计划数量不可修改，交期与已发数量仍可维护。'
          : `计划 ${plan.plan_no} 将进入下一状态。`,
      onOk: async () => {
        try {
          const response = action === 'submit' ? await submitSalesPlan(plan.id) : await approveSalesPlan(plan.id)
          if (response.code === 200) {
            message.success(`${labels[action]}成功`)
            await invalidateKeys([queryKeys.salesPlans()])
          } else {
            message.error(formatError({ message: response.message }, `${labels[action]}失败`))
          }
        } catch (error) {
          message.error(formatError(error, `${labels[action]}失败`))
        }
      },
    })
  }

  const handleDelete = (plan: SalesHead) => {
    modal.confirm({
      title: '确认删除',
      content: `确定删除销售计划 ${plan.plan_no} 吗？`,
      onOk: async () => {
        const response = await deleteSalesPlan(plan.id)
        if (response.code === 200) {
          message.success('删除成功')
          await invalidateKeys([queryKeys.salesPlans()])
        } else {
          message.error(formatError({ message: response.message }, '删除失败'))
        }
      },
    })
  }

  const columns: DataTableColumn<SalesHead>[] = [
    {
      title: '计划编号',
      dataIndex: 'plan_no',
      key: 'plan_no',
      width: 180,
      render: (_, record) => (
        <Link
          href={`/production/sales-plan/${record.id}`}
          className="font-mono font-medium text-[var(--brand-primary)] hover:underline"
        >
          {record.plan_no}
        </Link>
      ),
    },
    {
      title: '计划月份',
      dataIndex: 'plan_month',
      key: 'plan_month',
      width: 130,
      render: (_, record) => formatYearMonth(record.plan_month),
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 110,
      render: (_, record) => {
        const meta = productionStatusMeta(SALES_PLAN_STATUS, record.status)
        return <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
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
      title: '备注',
      dataIndex: 'remark',
      key: 'remark',
      width: 200,
      render: (_, record) => record.remark || '—',
    },
    {
      title: '操作',
      key: 'action',
      width: 260,
      fixed: 'right',
      render: (_, record) => (
        <Space size="small" wrap>
          <Link
            href={`/production/sales-plan/${record.id}`}
            className="text-[13px] text-[var(--brand-primary)] hover:underline"
          >
            明细
          </Link>
          {record.status === 'draft' && can(PERM.salesPlansSubmit) && (
            <Button type="link" size="small" icon={<SendOutlined />} onClick={() => handleTransition(record, 'submit')}>
              提交
            </Button>
          )}
          {record.status === 'submitted' && can(PERM.salesPlansApprove) && (
            <Button
              type="link"
              size="small"
              icon={<CheckOutlined />}
              onClick={() => handleTransition(record, 'approve')}
            >
              批准
            </Button>
          )}
          {(record.status === 'draft' || record.status === 'submitted') && can(PERM.salesPlansUpdate) && (
            <Button
              type="link"
              size="small"
              icon={<EditOutlined />}
              onClick={() => {
                setEditingPlan(record)
                setModalOpen(true)
              }}
            >
              编辑
            </Button>
          )}
          {(record.status === 'draft' || record.status === 'submitted') && can(PERM.salesPlansDelete) && (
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
      <PageHeader
        title="销售计划"
        subtitle="客户级明细录入；三级自动汇总（明细 → 品名+标准小计 → 产品汇总）；全表 KG 两位小数"
      />

      <DataTable<SalesHead>
        tableId="production-sales-plans"
        columns={columns}
        dataSource={plans}
        rowKey="id"
        loading={loading}
        serverSide
        toolbarExtra={
          can(PERM.salesPlansCreate) ? (
            <Button
              type="primary"
              icon={<PlusOutlined />}
              onClick={() => {
                setEditingPlan(null)
                setModalOpen(true)
              }}
            >
              新建计划
            </Button>
          ) : null
        }
        filters={[
          { key: 'plan_month', label: '计划月份', type: 'select', options: monthOptions },
          { key: 'status', label: '状态', type: 'select', options: statusFilterOptions(SALES_PLAN_STATUS) },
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

      <SalesPlanListModal
        open={modalOpen}
        plan={editingPlan}
        submitting={submitting}
        onCancel={() => setModalOpen(false)}
        onSubmit={handleSubmit}
      />
    </PageContainer>
  )
}
