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
  deleteSalesPlan,
  submitSalesPlan,
  approveSalesPlan,
  inspectSalesPlanImport,
  commitSalesPlanImport,
} from '@/actions/production'
import type { SalesPlanStatus } from '@/types/production'
import type { components } from '@/types/generated/schema'
import { SalesPlanListModal } from './SalesPlanListModal'

type SalesHead = components['schemas']['SalesPlanHeadResponse']
type SalesPlanImportInspect = components['schemas']['SalesPlanImportInspectResponse']

export function SalesPlanListClient() {
  const router = useRouter()
  const { message, modal } = useAppError()
  const invalidateKeys = useListRefresh()
  const { can } = usePermission()
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const [modalOpen, setModalOpen] = useState(false)
  const [importFile, setImportFile] = useState<File | null>(null)
  const [importInspect, setImportInspect] = useState<SalesPlanImportInspect | null>(null)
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
      const response = await createSalesPlan(payload)
      if (response.code !== 200) {
        message.error(formatError({ message: response.message }, '保存失败'))
        return
      }
      if (importFile) {
        const created = response.data as unknown as SalesHead
        const formData = new FormData()
        formData.append('file', importFile)
        const importResponse = await commitSalesPlanImport(created.id, formData)
        await invalidateKeys([queryKeys.salesPlans()])
        if (importResponse.code !== 200) {
          message.error(`计划已创建，但导入失败：${importResponse.message || '导入失败'}`)
          setModalOpen(false)
          setImportFile(null)
          setImportInspect(null)
          return
        }
        const result = importResponse.data as unknown as {
          imported_lines?: number
          imported_summaries?: number
          created_customers?: number
          created_salespeople?: number
          created_products?: number
          created_snapshots?: number
        }
        const createdMaster = [
          result.created_customers ? `客户 ${result.created_customers}` : '',
          result.created_salespeople ? `业务员 ${result.created_salespeople}` : '',
          result.created_products ? `产品 ${result.created_products}` : '',
        ]
          .filter(Boolean)
          .join(' / ')
        message.success(
          `导入计划成功：明细 ${result.imported_lines ?? 0} 行 / 汇总 ${result.imported_summaries ?? 0} 行 / 库存快照 ${
            result.created_snapshots ?? 0
          } 条${createdMaster ? ` / 自动新增 ${createdMaster}` : ''}`,
        )
        setModalOpen(false)
        setImportFile(null)
        setImportInspect(null)
        router.push(`/production/sales-plan/${created.id}`)
        return
      }
      message.success('创建成功')
      setModalOpen(false)
      await invalidateKeys([queryKeys.salesPlans()])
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
      const response = await inspectSalesPlanImport(formData)
      if (response.code !== 200) {
        message.error(formatError({ message: response.message }, '解析失败'))
        return
      }
      const inspect = response.data as unknown as SalesPlanImportInspect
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
    setImportFile(null)
    setImportInspect(null)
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
      width: 280,
      render: (_, record) => (
        <Space size="small" wrap>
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
            <Button type="link" size="small" icon={<EditOutlined />} href={`/production/sales-plan/${record.id}`}>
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
      <PageHeader title="销售计划" />

      <DataTable<SalesHead>
        tableId="production-sales-plans"
        columns={columns}
        dataSource={plans}
        rowKey="id"
        loading={loading}
        serverSide
        toolbarExtra={
          can(PERM.salesPlansCreate) ? (
            <Space>
              <Button
                type="primary"
                icon={<PlusOutlined />}
                onClick={() => {
                  setImportFile(null)
                  setImportInspect(null)
                  setModalOpen(true)
                }}
              >
                新建计划
              </Button>
              {can(PERM.salesImportsCreate) && (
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
                accept=".xlsx,.xlsm,.xls"
                className="hidden"
                onChange={(event) => void handleImportFileChange(event)}
              />
            </Space>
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
        inspect={importInspect}
        importFileName={importFile?.name ?? null}
        submitting={submitting}
        onCancel={closeModal}
        onSubmit={handleSubmit}
      />
    </PageContainer>
  )
}
