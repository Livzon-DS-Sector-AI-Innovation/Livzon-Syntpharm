'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Alert, App, Button, Form, Input, Modal, Space, Table, Tag } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { useQuery } from '@tanstack/react-query'

import { fetchOffboardingReconciliation } from '@/lib/api/client/hr'
import { backfillOffboardingFlow } from '@/actions/hr'
import { isOffboardingMockEnabled, mockReconciliationItems } from '@/lib/hr/offboardingMock'
import type { OffboardingReconciliationItem } from '@/types/hr'

interface Props {
  initialItems: OffboardingReconciliationItem[]
}

export default function OffboardingReconciliationClient({ initialItems }: Props) {
  const router = useRouter()
  const { message } = App.useApp()
  const mockEnabled = isOffboardingMockEnabled()
  const [target, setTarget] = useState<OffboardingReconciliationItem | null>(null)
  const [loading, setLoading] = useState(false)
  const [form] = Form.useForm()

  const { data, isFetching, refetch } = useQuery({
    queryKey: ['hr-offboarding-reconciliation', mockEnabled],
    queryFn: () => (mockEnabled ? Promise.resolve(mockReconciliationItems()) : fetchOffboardingReconciliation()),
    initialData: initialItems,
    staleTime: 0,
  })

  const columns: ColumnsType<OffboardingReconciliationItem> = [
    { title: '飞书实例号', dataIndex: 'instance_code', width: 280 },
    { title: '审批名称', dataIndex: 'approval_name', width: 160 },
    { title: '员工姓名', dataIndex: 'employee_name', width: 110, render: (value?: string | null) => value ?? '—' },
    { title: '飞书状态', dataIndex: 'raw_status', width: 100, render: (value: string) => <Tag>{value}</Tag> },
    {
      title: '发起时间',
      dataIndex: 'started_at',
      width: 180,
      render: (value: string | null) => (value ? new Date(value).toLocaleString('zh-CN') : '—'),
    },
    {
      title: '操作',
      key: 'actions',
      render: (_, row) => (
        <Button
          type="primary"
          size="small"
          onClick={() => {
            setTarget(row)
            form.resetFields()
          }}
        >
          一键补建
        </Button>
      ),
    },
  ]

  return (
    <div className="space-y-3">
      <Alert
        type="warning"
        showIcon
        message="这里列出「飞书已通过、平台没有对应流程」的实例。"
        description="一键补建会按飞书数据建立流程，并把来源标记为「人工补建」；演示模式下只提示，不写入数据。"
      />
      <Space>
        <Button onClick={() => refetch()} loading={isFetching}>
          重新核对
        </Button>
      </Space>
      <Table<OffboardingReconciliationItem>
        rowKey="instance_code"
        size="middle"
        loading={isFetching}
        pagination={false}
        columns={columns}
        dataSource={data ?? []}
      />
      <Modal
        title="补建离职流程"
        open={target !== null}
        onCancel={() => setTarget(null)}
        confirmLoading={loading}
        onOk={async () => {
          if (!target) return
          if (mockEnabled) {
            message.info('演示数据：补建接口接入后可用，补建后来源将标记为「人工补建」。')
            setTarget(null)
            return
          }
          const values = await form.validateFields()
          setLoading(true)
          try {
            const payload: Record<string, unknown> = { instance_code: target.instance_code }
            Object.entries(values).forEach(([key, value]) => {
              if (value !== undefined && value !== null && value !== '') payload[key] = value
            })
            const res = (await backfillOffboardingFlow(payload)) as { data?: { id?: string } }
            message.success('已补建流程')
            setTarget(null)
            if (res?.data?.id) router.push(`/hr/offboarding/flows/${res.data.id}`)
          } catch (error) {
            message.error(error instanceof Error ? error.message : '补建失败')
          } finally {
            setLoading(false)
          }
        }}
      >
        <Form form={form} layout="vertical">
          <Form.Item label="实例号">
            <Input value={target?.instance_code} disabled />
          </Form.Item>
          <Form.Item name="name" label="姓名（飞书未匹配到员工档案时填写）">
            <Input maxLength={64} />
          </Form.Item>
          <Form.Item name="leave_category" label="离职类别">
            <Input placeholder="主动离职 / 实习生离职" maxLength={16} />
          </Form.Item>
          <Form.Item name="leave_reason" label="离职原因">
            <Input maxLength={255} />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  )
}