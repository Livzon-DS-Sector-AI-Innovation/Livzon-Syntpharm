'use client'

import { Divider, Empty, Space, Tag, Timeline } from 'antd'

import type { OffboardingNode } from '@/types/hr'

export const NODE_STATUS_LABEL: Record<string, string> = {
  pending: '未开始',
  active: '处理中',
  approved: '已通过',
  rejected: '已驳回',
  skipped: '已跳过',
  signed: '已签字',
}

export const NODE_STATUS_COLOR: Record<string, string> = {
  active: '#1677ff',
  approved: '#52c41a',
  rejected: '#ff4d4f',
  skipped: '#bfbfbf',
  pending: '#bfbfbf',
  signed: '#52c41a',
}

export function formatNodeTime(value?: string | null): string {
  return value ? new Date(value).toLocaleString('zh-CN') : '—'
}

export function formatHours(hours?: number | null): string {
  if (hours === null || hours === undefined) return '—'
  if (hours < 24) return `${hours.toFixed(1)} 小时`
  return `${(hours / 24).toFixed(1)} 天`
}

interface Props {
  nodes: OffboardingNode[]
  /** 是否显示「第 N 轮审批」分隔，默认显示 */
  showRounds?: boolean
}

/** 审批节点时间线：详情页与「我的离职」共用，避免两处渲染口径分叉。 */
export default function OffboardingNodeTimeline({ nodes, showRounds = true }: Props) {
  if (!nodes.length) return <Empty description="暂无审批节点（等待飞书同步）" />

  const rounds = Array.from(new Set(nodes.map((node) => node.round))).sort((a, b) => a - b)

  return (
    <Space direction="vertical" size="large" style={{ width: '100%' }}>
      {rounds.map((round) => (
        <div key={round}>
          {showRounds && rounds.length > 1 ? <Divider plain>第 {round} 轮审批</Divider> : null}
          <Timeline
            items={nodes
              .filter((node) => node.round === round)
              .sort((a, b) => a.seq - b.seq)
              .map((node) => ({
                color: NODE_STATUS_COLOR[node.status] ?? '#bfbfbf',
                children: (
                  <div className="space-y-1">
                    <Space wrap size={6}>
                      <strong>{node.node_name}</strong>
                      <Tag color={node.status === 'rejected' ? 'red' : node.status === 'active' ? 'blue' : undefined}>
                        {NODE_STATUS_LABEL[node.status] ?? node.status}
                      </Tag>
                      {node.is_overdue ? <Tag color="red">超时</Tag> : null}
                      {node.node_code.startsWith('unknown_') ? <Tag color="orange">映射缺失</Tag> : null}
                    </Space>
                    <div className="text-xs text-gray-500">
                      处理人：{node.owner_name ?? '—'} · 进入：{formatNodeTime(node.entered_at)} · 完成：
                      {formatNodeTime(node.finished_at)}
                      {node.elapsed_hours !== null && node.elapsed_hours !== undefined
                        ? ` · 停留 ${formatHours(node.elapsed_hours)}`
                        : ''}
                    </div>
                    {node.comment ? <div className="text-xs text-gray-700">意见：{node.comment}</div> : null}
                  </div>
                ),
              }))}
          />
        </div>
      ))}
    </Space>
  )
}