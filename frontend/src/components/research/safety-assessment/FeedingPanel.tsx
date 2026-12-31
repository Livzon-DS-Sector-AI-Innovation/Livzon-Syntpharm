'use client'

import { Alert, Card, Empty, Space, Table, Tag, Typography } from 'antd'
import type { ColumnsType } from 'antd/es/table'

import { feedingLevelColor, type SaFeedingRisk } from '@/types/research/safety-assessment'

interface FeedingPanelProps {
  risks: SaFeedingRisk[]
  /** 该反应是否已跑过评估（用来区分"没算过"和"算过但为空"） */
  assessed: boolean
}

const LEVEL_LABELS: Record<string, string> = {
  high: '高',
  medium: '中',
  low: '低',
}

/**
 * 投料风险页签。
 *
 * 数据来自评估运行时 `infer_feeding_risks()` 的产出（已落 sa_feeding_risks），
 * 这里只做展示，不提供编辑——口径统一由评估结果决定。
 */
export function FeedingPanel({ risks, assessed }: FeedingPanelProps) {
  const columns: ColumnsType<SaFeedingRisk> = [
    { title: '关注点', dataIndex: 'step_desc', width: 140, render: (value: string | null) => value || '—' },
    {
      title: '风险等级',
      dataIndex: 'risk_level',
      width: 100,
      render: (value: string | null) => (
        <Tag color={feedingLevelColor(value)}>{LEVEL_LABELS[value ?? ''] ?? value ?? '—'}</Tag>
      ),
    },
    { title: '判断依据', dataIndex: 'reason', render: (value: string | null) => value || '—' },
    { title: '建议措施', dataIndex: 'suggestion', render: (value: string | null) => value || '—' },
  ]

  if (risks.length === 0) {
    return (
      <Card size="small" styles={{ body: { padding: 24 } }}>
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description={
            assessed
              ? '本次评估没有产生投料风险条目（工艺描述里可能缺少投料方式/控温等信息）'
              : '还没有评估结果。点右上角「运行评估」后查看'
          }
        />
      </Card>
    )
  }

  return (
    <Space orientation="vertical" size={12} style={{ width: '100%' }}>
      <Alert
        type="info"
        showIcon
        title="投料环节风险"
        description="由评估根据热风险等级与工艺描述推断，重点看「控温要求」这类高风险项。"
      />
      <Card size="small" styles={{ body: { padding: 0 } }}>
        <Table<SaFeedingRisk>
          size="small"
          rowKey="id"
          columns={columns}
          dataSource={[...risks].sort((a, b) => a.sort_order - b.sort_order)}
          pagination={false}
        />
      </Card>
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        共 {risks.length} 条（按工艺描述识别出的工序推断：投料 / 反应 / 浓缩 / 结晶 / 过滤 / 干燥 / 取样）；
        如有与实际不符的条目可直接编辑，或完善「工艺描述」后重新运行评估。
      </Typography.Text>
    </Space>
  )
}