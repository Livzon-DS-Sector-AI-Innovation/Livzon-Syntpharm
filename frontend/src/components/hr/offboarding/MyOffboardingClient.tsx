'use client'

import { useState } from 'react'
import { Button, DatePicker, Drawer, Form, Input, Select, Typography } from 'antd'
import { PlusOutlined } from '@ant-design/icons'
import { useQuery } from '@tanstack/react-query'
import dayjs from 'dayjs'

import { DataUnavailable } from '@/components/common/DataUnavailable'
import { ErrorAlert } from '@/components/common/ErrorAlert'
import {
  DataTable,
  PageContainer,
  PageHeader,
  StatusBadge,
  type DataTableColumn,
} from '@/components/ui'
import { createOffboardingDraftAction } from '@/actions/hr'
import { useListRefresh } from '@/hooks/useListRefresh'
import { fetchMyOffboardingFlows } from '@/lib/api/client/hr'
import { getStatusMeta, OFFBOARDING_FLOW_STATUS } from '@/lib/hr/offboarding-status'
import { queryKeys } from '@/lib/query/keys'
import type { OffboardingFlowSummary } from '@/types/hr'
import OffboardingTabs from './OffboardingTabs'

interface MyOffboardingClientProps {
  initialItems: OffboardingFlowSummary[]
  initialTotal: number
}

export default function MyOffboardingClient({ initialItems, initialTotal }: MyOffboardingClientProps) {
  const refreshList = useListRefresh()
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [form] = Form.useForm<{
    leave_category: string
    expect_leave_date?: dayjs.Dayjs
    leave_reason?: string
  }>()

  const query = useQuery({
    queryKey: queryKeys.hrMyOffboardingFlows({ page: 1, page_size: 20 }),
    queryFn: () => fetchMyOffboardingFlows({ page: 1, page_size: 20 }),
    initialData: { items: initialItems, total: initialTotal },
    staleTime: 0,
  })

  const handleCreateDraft = async (values: {
    leave_category: string
    expect_leave_date?: dayjs.Dayjs
    leave_reason?: string
  }) => {
    setError(null)
    setSubmitting(true)
    try {
      await createOffboardingDraftAction({
        leave_category: values.leave_category,
        expect_leave_date: values.expect_leave_date ? values.expect_leave_date.format('YYYY-MM-DD') : undefined,
        leave_reason: values.leave_reason,
      })
      setDrawerOpen(false)
      form.resetFields()
      await refreshList([queryKeys.hrMyOffboardingFlows()])
    } catch (err) {
      setError(err)
    } finally {
      setSubmitting(false)
    }
  }

  const columns: DataTableColumn<OffboardingFlowSummary>[] = [
    {
      title: '流程编号',
      dataIndex: 'flow_no',
      key: 'flow_no',
      width: 160,
    },
    {
      title: '离职类别',
      dataIndex: 'leave_category',
      key: 'leave_category',
      width: 120,
      render: (v: string | null) => v || '—',
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 120,
      render: (val: string) => {
        const meta = getStatusMeta(OFFBOARDING_FLOW_STATUS, val)
        return <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
      },
    },
    {
      title: '当前节点',
      dataIndex: 'current_node_name',
      key: 'current_node_name',
      width: 180,
      render: (v: string | null) => v || '—',
    },
    {
      title: '预计离职日',
      key: 'expect_leave_date',
      width: 130,
      render: (_: unknown, record) => record.leave_date || record.expect_leave_date || '—',
    },
    {
      title: '当前责任人',
      key: 'owners',
      render: (_: unknown, record) =>
        (record.next_owner_names ?? []).length > 0 ? (
          (record.next_owner_names ?? []).join('、')
        ) : (
          <Typography.Text type="secondary">—</Typography.Text>
        ),
    },
  ]

  const items = query.data?.items ?? []

  return (
    <PageContainer variant="list">
      <PageHeader
        title="我的离职"
        subtitle="查看本人离职进度、历史驳回与撤回记录"
        breadcrumbs={[
          { label: '人事管理', href: '/hr' },
          { label: '离职管理', href: '/hr/offboarding' },
          { label: '我的离职' },
        ]}
      />
      <OffboardingTabs />

      {Boolean(error) && <ErrorAlert error={error} />}

      {query.isError ? (
        <DataUnavailable title="我的离职记录加载失败" onRetry={() => void query.refetch()} />
      ) : (
        <DataTable<OffboardingFlowSummary>
          rowKey="id"
          columns={columns}
          dataSource={items}
          loading={query.isFetching}
          toolbarExtra={
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setDrawerOpen(true)}>
              新建预填草稿
            </Button>
          }
          pagination={false}
        />
      )}

      <Drawer
        title="新建离职预填草稿"
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        extra={
          <Button type="primary" loading={submitting} onClick={() => form.submit()}>
            保存草稿
          </Button>
        }
      >
        <Form
          form={form}
          layout="vertical"
          initialValues={{ leave_category: '主动离职' }}
          onFinish={handleCreateDraft}
        >
          <Form.Item name="leave_category" label="离职类别" rules={[{ required: true }]}>
            <Select
              options={[
                { label: '主动离职', value: '主动离职' },
                { label: '实习生离职', value: '实习生离职' },
              ]}
            />
          </Form.Item>
          <Form.Item name="expect_leave_date" label="预计最后工作日">
            <DatePicker className="w-full" />
          </Form.Item>
          <Form.Item name="leave_reason" label="离职原因">
            <Input.TextArea rows={3} placeholder="选填：个人原因说明" />
          </Form.Item>
        </Form>
      </Drawer>
    </PageContainer>
  )
}
