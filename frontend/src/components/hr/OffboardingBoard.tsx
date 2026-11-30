'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Card, Col, Empty, Input, Row, Space, Statistic, Table, Tag } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { useQuery } from '@tanstack/react-query'

import { fetchOffboardingBoard } from '@/lib/api/client/hr'
import { isOffboardingMockEnabled, mockBoard } from '@/lib/hr/offboardingMock'
import type { OffboardingBoard, OffboardingFlowSummary } from '@/types/hr'

interface Props {
  initialBoard: OffboardingBoard
}

function overdueText(deadline?: string | null): string {
  if (!deadline) return '—'
  const diffHours = (Date.now() - new Date(deadline).getTime()) / 3600000
  if (diffHours <= 0) return '未超时'
  if (diffHours < 24) return `${diffHours.toFixed(1)} 小时`
  return `${Math.floor(diffHours / 24)} 天 ${Math.round(diffHours % 24)} 小时`
}

export default function OffboardingBoardClient({ initialBoard }: Props) {
  const router = useRouter()
  const [department, setDepartment] = useState('')

  const mockEnabled = isOffboardingMockEnabled()
  const { data, isFetching } = useQuery({
    queryKey: ['hr-offboarding-board', department, mockEnabled],
    queryFn: () =>
      mockEnabled ? mockBoard(department || undefined) : fetchOffboardingBoard(department || undefined),
    initialData: department ? undefined : initialBoard,
    staleTime: 0,
    refetchInterval: 120_000,
  })

  const board = data ?? initialBoard

  const columns: ColumnsType<OffboardingFlowSummary> = [
    { title: '流程号', dataIndex: 'flow_no', width: 130 },
    { title: '姓名', dataIndex: 'name', width: 90 },
    {
      title: '部门',
      key: 'dept',
      width: 170,
      render: (_, row) => `${row.department_level1}${row.department_level2 ? ` / ${row.department_level2}` : ''}`,
    },
    { title: '当前节点', dataIndex: 'current_node_name', width: 160 },
    {
      title: '停留时长',
      dataIndex: 'elapsed_hours',
      width: 110,
      render: (value: number | null) =>
        value === null || value === undefined ? '—' : `${(value / 24).toFixed(1)} 天`,
    },
    {
      title: '超时时长',
      key: 'overdue',
      width: 130,
      render: (_, row) =>
        row.current_node_deadline_at ? (
          <span className={row.is_overdue ? 'font-medium text-red-600' : 'text-gray-500'}>
            {overdueText(row.current_node_deadline_at)}
          </span>
        ) : (
          '—'
        ),
    },
    {
      title: '责任人',
      dataIndex: 'next_owner_names',
      width: 150,
      render: (value: string[] | null) => (value?.length ? value.join('、') : '—'),
    },
    {
      title: '状态',
      dataIndex: 'status_label',
      width: 100,
      render: (value: string) => <Tag color="orange">{value}</Tag>,
    },
  ]

  return (
    <div className="space-y-4">
      <Row gutter={16}>
        <Col xs={24} md={8}>
          <Card>
            <Statistic title="卡点流程（超 2 个工作日）" value={board.stuck_total} valueStyle={{ color: '#cf1322' }} />
          </Card>
        </Col>
        <Col xs={24} md={16}>
          <Card title="按部门下钻" size="small">
            <Space wrap>
              <Input
                allowClear
                placeholder="输入一级/二级部门名称"
                style={{ width: 240 }}
                onChange={(event) => setDepartment(event.target.value.trim())}
              />
              {board.departments.slice(0, 8).map((item) => (
                <Tag
                  key={item.department_level1}
                  color={item.stuck > 0 ? 'red' : 'default'}
                  style={{ cursor: 'pointer' }}
                  onClick={() => setDepartment(item.department_level1)}
                >
                  {item.department_level1}：卡点 {item.stuck} / 在办 {item.total}
                </Tag>
              ))}
            </Space>
          </Card>
        </Col>
      </Row>

      <Card title="卡点清单" extra={<span className="text-xs text-gray-500">每 2 分钟刷新</span>}>
        {board.items.length ? (
          <Table<OffboardingFlowSummary>
            rowKey="id"
            size="middle"
            loading={isFetching}
            pagination={false}
            columns={columns}
            dataSource={board.items}
            onRow={(row) => ({
              style: { cursor: 'pointer' },
              onClick: () => router.push(`/hr/offboarding/flows/${row.id}`),
            })}
          />
        ) : (
          <Empty description="当前没有超过阈值的卡点流程" />
        )}
      </Card>
    </div>
  )
}