'use client'

import { useMemo } from 'react'
import { Empty, Table, Tag } from 'antd'
import type { ColumnsType } from 'antd/es/table'

import type { OffboardingNode } from '@/types/hr'
import { NODE_STATUS_LABEL, formatHours, formatNodeTime } from './OffboardingNodeTimeline'

interface AuditRow {
  key: string
  round: number
  seq: number
  node_name: string
  result: string
  owner_name?: string | null
  finished_at?: string | null
  elapsed_hours?: number | null
  comment?: string | null
}

interface Props {
  nodes: OffboardingNode[]
}

const RESULT_COLOR: Record<string, string> = {
  approved: 'green',
  rejected: 'red',
  skipped: 'default',
}

/**
 * 审核记录：由飞书回传的流程节点派生，不额外请求接口。
 * 飞书未回传意见时显示「—」，不臆造审核结论。
 */
export default function OffboardingAuditRecords({ nodes }: Props) {
  const rows = useMemo<AuditRow[]>(
    () =>
      nodes
        .filter((node) => ['approved', 'rejected', 'skipped'].includes(node.status))
        .filter((node) => node.node_type !== 'apply')
        .sort((a, b) => (a.round === b.round ? a.seq - b.seq : a.round - b.round))
        .map((node) => ({
          key: `${node.round}-${node.seq}`,
          round: node.round,
          seq: node.seq,
          node_name: node.node_name,
          result: node.status,
          owner_name: node.owner_name,
          finished_at: node.finished_at,
          elapsed_hours: node.elapsed_hours,
          comment: node.comment,
        })),
    [nodes],
  )

  if (!rows.length) {
    return <Empty description="暂无审核记录：流程尚未进入审批，或飞书未回传审核意见" />
  }

  const columns: ColumnsType<AuditRow> = [
    { title: '轮次', dataIndex: 'round', width: 70, render: (value: number) => `第 ${value} 轮` },
    { title: '节点', dataIndex: 'node_name', width: 160 },
    {
      title: '审核结论',
      dataIndex: 'result',
      width: 110,
      render: (value: string) => (
        <Tag color={RESULT_COLOR[value]}>{value === 'skipped' ? '自动跳过' : (NODE_STATUS_LABEL[value] ?? value)}</Tag>
      ),
    },
    { title: '审核人', dataIndex: 'owner_name', width: 120, render: (value?: string | null) => value ?? '—' },
    {
      title: '完成时间',
      dataIndex: 'finished_at',
      width: 170,
      render: (value?: string | null) => formatNodeTime(value),
    },
    {
      title: '耗时',
      dataIndex: 'elapsed_hours',
      width: 100,
      render: (value?: number | null) => formatHours(value),
    },
    {
      title: '审核意见',
      dataIndex: 'comment',
      render: (value?: string | null) => value || <span className="text-gray-400">—</span>,
    },
  ]

  return (
    <div className="space-y-2">
      <Table<AuditRow> rowKey="key" size="small" pagination={false} columns={columns} dataSource={rows} />
      <div className="text-xs text-gray-500">
        审核记录由飞书流程节点回传派生，飞书未填写意见时显示「—」，平台不额外记录审核结论。
      </div>
    </div>
  )
}