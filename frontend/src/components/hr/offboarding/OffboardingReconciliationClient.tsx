'use client'

import { useMemo, useState } from 'react'
import { Button, DatePicker, Drawer, Form, Input, Modal, Space, Typography } from 'antd'
import { SyncOutlined } from '@ant-design/icons'
import { useQuery } from '@tanstack/react-query'
import dayjs from 'dayjs'

import { DataUnavailable } from '@/components/common/DataUnavailable'
import { ErrorAlert } from '@/components/common/ErrorAlert'
import {
  DataTable,
  FilterBar,
  PageContainer,
  PageHeader,
  StatusBadge,
  type DataTableColumn,
  type FilterFieldConfig,
} from '@/components/ui'
import {
  backfillOffboardingReconciliationAction,
  ignoreOffboardingReconciliationAction,
  triggerOffboardingReconciliationAction,
} from '@/actions/hr'
import { useListRefresh } from '@/hooks/useListRefresh'
import { useOffboardingAccess } from '@/hooks/useOffboardingAccess'
import { usePollingJob } from '@/hooks/usePollingJob'
import { useUrlFilterState } from '@/hooks/useUrlFilterState'
import { fetchOffboardingJob, fetchOffboardingReconciliation } from '@/lib/api/client/hr'
import {
  getStatusMeta,
  RECONCILIATION_ANOMALY_STATUS,
  RECONCILIATION_ITEM_STATUS,
} from '@/lib/hr/offboarding-status'
import { queryKeys } from '@/lib/query/keys'
import type { OffboardingReconciliationItem } from '@/types/hr'
import OffboardingTabs from './OffboardingTabs'

interface OffboardingReconciliationClientProps {
  initialItems: OffboardingReconciliationItem[]
  initialTotal: number
}

export default function OffboardingReconciliationClient({
  initialItems,
  initialTotal,
}: OffboardingReconciliationClientProps) {
  const access = useOffboardingAccess()
  const refreshList = useListRefresh()
  const [actionError, setActionError] = useState<unknown>(null)
  const [jobId, setJobId] = useState<string | null>(null)
  const [startedAt, setStartedAt] = useState<number | null>(null)
  const [backfillTarget, setBackfillTarget] = useState<OffboardingReconciliationItem | null>(null)
  const [ignoreTarget, setIgnoreTarget] = useState<OffboardingReconciliationItem | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const [backfillForm] = Form.useForm<{
    name?: string
    department_level1?: string
    position?: string
    hire_date?: dayjs.Dayjs
    leave_date?: dayjs.Dayjs
    id_card_no?: string
    resolution_note?: string
  }>()
  const [ignoreForm] = Form.useForm<{ resolution_note: string }>()

  const [filters, setFilters, resetFilters] = useUrlFilterState({
    defaults: { status: '', anomaly_type: '', page: 1, page_size: 20 },
    transientKeys: ['page', 'page_size'],
  })

  const isDefault = !filters.status && !filters.anomaly_type && filters.page === 1 && filters.page_size === 20
  const initialData = useMemo(
    () => (isDefault ? { items: initialItems, total: initialTotal } : undefined),
    [isDefault, initialItems, initialTotal],
  )

  const query = useQuery({
    queryKey: queryKeys.hrOffboardingReconciliation(filters),
    queryFn: () =>
      fetchOffboardingReconciliation({
        status: filters.status || undefined,
        anomaly_type: filters.anomaly_type || undefined,
        page: Number(filters.page) || 1,
        page_size: Number(filters.page_size) || 20,
      }),
    initialData,
    staleTime: 0,
  })

  const job = usePollingJob({
    jobId,
    startedAt,
    queryKey: queryKeys.hrOffboardingJob(jobId ?? 'none'),
    fetchJob: fetchOffboardingJob,
  })

  const handleRunReconcile = async () => {
    setActionError(null)
    try {
      const id = await triggerOffboardingReconciliationAction()
      setJobId(id)
      setStartedAt(Date.now())
    } catch (err) {
      setActionError(err)
    }
  }

  const handleBackfill = async (values: {
    name?: string
    department_level1?: string
    position?: string
    hire_date?: dayjs.Dayjs
    leave_date?: dayjs.Dayjs
    id_card_no?: string
    resolution_note?: string
  }) => {
    if (!backfillTarget) return
    setActionError(null)
    setSubmitting(true)
    try {
      await backfillOffboardingReconciliationAction(backfillTarget.id, {
        name: values.name,
        department_level1: values.department_level1,
        position: values.position,
        hire_date: values.hire_date ? values.hire_date.format('YYYY-MM-DD') : undefined,
        leave_date: values.leave_date ? values.leave_date.format('YYYY-MM-DD') : undefined,
        id_card_no: values.id_card_no,
        resolution_note: values.resolution_note,
      })
      setBackfillTarget(null)
      await refreshList([queryKeys.hrOffboardingReconciliation(), queryKeys.hrDepartureRecords()])
    } catch (err) {
      setActionError(err)
    } finally {
      setSubmitting(false)
    }
  }

  const handleIgnore = async (values: { resolution_note: string }) => {
    if (!ignoreTarget) return
    setActionError(null)
    setSubmitting(true)
    try {
      await ignoreOffboardingReconciliationAction(ignoreTarget.id, { resolution_note: values.resolution_note })
      setIgnoreTarget(null)
      await refreshList([queryKeys.hrOffboardingReconciliation()])
    } catch (err) {
      setActionError(err)
    } finally {
      setSubmitting(false)
    }
  }

  const filterFields: FilterFieldConfig[] = [
    {
      key: 'status',
      type: 'select',
      label: '核对状态',
      placeholder: '全部',
      options: [
        { label: '待核对', value: 'pending' },
        { label: '已补建', value: 'resolved' },
        { label: '已忽略', value: 'ignored' },
      ],
    },
    {
      key: 'anomaly_type',
      type: 'select',
      label: '异常类型',
      placeholder: '全部',
      options: [
        { label: '平台漏单', value: 'missing_in_platform' },
        { label: '节点未映射', value: 'unmapped_node' },
        { label: '状态冲突', value: 'status_conflict' },
      ],
    },
  ]

  const columns: DataTableColumn<OffboardingReconciliationItem>[] = [
    {
      title: '飞书实例号',
      dataIndex: 'feishu_instance_code',
      key: 'feishu_instance_code',
      width: 190,
    },
    {
      title: '异常类型',
      dataIndex: 'anomaly_type',
      key: 'anomaly_type',
      width: 120,
      render: (val: string) => {
        const meta = getStatusMeta(RECONCILIATION_ANOMALY_STATUS, val)
        return <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
      },
    },
    {
      title: '姓名',
      dataIndex: 'applicant_name',
      key: 'applicant_name',
      width: 100,
      render: (val: string | null) => val || '—',
    },
    {
      title: '部门',
      dataIndex: 'department_name',
      key: 'department_name',
      width: 140,
      render: (val: string | null) => val || '—',
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 100,
      render: (val: string) => {
        const meta = getStatusMeta(RECONCILIATION_ITEM_STATUS, val)
        return <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
      },
    },
    {
      title: '异常说明',
      dataIndex: 'detail_summary',
      key: 'detail_summary',
      ellipsis: true,
      render: (val: string | null) => val || '—',
    },
    {
      title: '操作',
      key: 'action',
      width: 160,
      fixed: 'right',
      render: (_: unknown, record) =>
        record.status === 'pending' && access.canManage ? (
          <Space size="small">
            <Button
              type="link"
              size="small"
              onClick={() => {
                setBackfillTarget(record)
                backfillForm.setFieldsValue({
                  name: record.applicant_name ?? undefined,
                  department_level1: record.department_name ?? undefined,
                })
              }}
            >
              一键补建
            </Button>
            <Button
              type="link"
              size="small"
              onClick={() => {
                setIgnoreTarget(record)
                ignoreForm.resetFields()
              }}
            >
              忽略
            </Button>
          </Space>
        ) : (
          <Typography.Text type="secondary">{record.resolution_note || '—'}</Typography.Text>
        ),
    },
  ]

  const items = query.data?.items ?? []
  const total = query.data?.total ?? 0

  return (
    <PageContainer variant="list">
      <PageHeader
        title="漏单核对"
        subtitle="每日 01:00 自动对账近 30 天飞书审批实例，发现异常可一键补建台账"
        breadcrumbs={[
          { label: '人事管理', href: '/hr' },
          { label: '离职管理', href: '/hr/offboarding' },
          { label: '漏单核对' },
        ]}
      />
      <OffboardingTabs />

      {Boolean(actionError) && <ErrorAlert error={actionError} />}
      {job.phase === 'done' && (
        <div className="rounded-lg bg-[var(--color-surface-soft)] px-4 py-2 text-[var(--sem-success)]">
          对账核查已完成。
          <Button
            type="link"
            size="small"
            onClick={() => {
              setJobId(null)
              setStartedAt(null)
              void refreshList([queryKeys.hrOffboardingReconciliation()])
            }}
          >
            刷新列表
          </Button>
        </div>
      )}

      <FilterBar
        filters={filterFields}
        filterValues={{
          status: filters.status || undefined,
          anomaly_type: filters.anomaly_type || undefined,
        }}
        onFilterChange={(key, val) => setFilters({ [key]: val ? String(val) : '', page: 1 })}
        onReset={resetFilters}
      />

      {query.isError ? (
        <DataUnavailable title="核对列表加载失败" onRetry={() => void query.refetch()} />
      ) : (
        <DataTable<OffboardingReconciliationItem>
          rowKey="id"
          columns={columns}
          dataSource={items}
          loading={query.isFetching}
          toolbarExtra={
            access.canManage ? (
              <Button
                type="primary"
                icon={<SyncOutlined />}
                loading={job.phase === 'running'}
                onClick={() => void handleRunReconcile()}
              >
                立即核对
              </Button>
            ) : undefined
          }
          pagination={{
            current: Number(filters.page) || 1,
            pageSize: Number(filters.page_size) || 20,
            total,
            showTotal: (t) => `共 ${t} 条`,
            onChange: (p, ps) => setFilters({ page: p, page_size: ps }),
          }}
        />
      )}

      <Drawer
        title="一键补建离职流程与台账"
        open={Boolean(backfillTarget)}
        onClose={() => setBackfillTarget(null)}
        extra={
          <Button type="primary" loading={submitting} onClick={() => backfillForm.submit()}>
            确认补建
          </Button>
        }
      >
        <Form form={backfillForm} layout="vertical" onFinish={handleBackfill}>
          <Form.Item name="name" label="姓名" rules={[{ required: true, message: '请填写姓名' }]}>
            <Input placeholder="例：张三" />
          </Form.Item>
          <Form.Item name="department_level1" label="一级部门">
            <Input placeholder="例：生产部" />
          </Form.Item>
          <Form.Item name="position" label="岗位">
            <Input placeholder="例：操作工" />
          </Form.Item>
          <Form.Item name="hire_date" label="入职日期">
            <DatePicker className="w-full" />
          </Form.Item>
          <Form.Item name="leave_date" label="离职日期">
            <DatePicker className="w-full" />
          </Form.Item>
          <Form.Item name="id_card_no" label="身份证号">
            <Input placeholder="例：440402********1234" />
          </Form.Item>
          <Form.Item name="resolution_note" label="补建备注">
            <Input.TextArea rows={2} placeholder="选填" />
          </Form.Item>
        </Form>
      </Drawer>

      <Modal
        title="忽略对账异常"
        open={Boolean(ignoreTarget)}
        onCancel={() => setIgnoreTarget(null)}
        onOk={() => ignoreForm.submit()}
        confirmLoading={submitting}
      >
        <Form form={ignoreForm} layout="vertical" onFinish={handleIgnore}>
          <Form.Item name="resolution_note" label="忽略原因" rules={[{ required: true, message: '请填写忽略原因' }]}>
            <Input.TextArea rows={3} placeholder="例：测试审批单" />
          </Form.Item>
        </Form>
      </Modal>
    </PageContainer>
  )
}
