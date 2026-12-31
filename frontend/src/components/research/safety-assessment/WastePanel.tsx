'use client'

import { Alert, Card, Empty, Space, Table, Tag, Typography } from 'antd'
import type { ColumnsType } from 'antd/es/table'

import { wasteTypeLabel, type SaWasteStream } from '@/types/research/safety-assessment'

interface WastePanelProps {
  streams: SaWasteStream[]
  assessed: boolean
}

const TYPE_COLORS: Record<string, string> = {
  gas: 'blue',
  liquid: 'cyan',
  solid: 'gold',
}

/**
 * 三废页签。
 *
 * 数据来自评估运行时 `infer_waste_streams()`（已落 sa_waste_streams），
 * 按废液/废气/废固分组展示，含建议处置方式。
 */
export function WastePanel({ streams, assessed }: WastePanelProps) {
  const columns: ColumnsType<SaWasteStream> = [
    {
      title: '类别',
      dataIndex: 'waste_type',
      width: 90,
      render: (value: string | null) => <Tag color={TYPE_COLORS[value ?? ''] ?? 'default'}>{wasteTypeLabel(value)}</Tag>,
    },
    { title: '组分', dataIndex: 'component', width: 220, render: (value: string | null) => value || '—' },
    { title: '估算量', dataIndex: 'amount', width: 110, render: (value: string | null) => value || '—' },
    { title: '建议处置', dataIndex: 'handling', render: (value: string | null) => value || '—' },
  ]

  if (streams.length === 0) {
    return (
      <Card size="small" styles={{ body: { padding: 24 } }}>
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description={
            assessed
              ? '本次评估没有识别出三废（物料里可能缺少溶剂/试剂信息）'
              : '还没有评估结果。点右上角「运行评估」后查看'
          }
        />
      </Card>
    )
  }

  const counts = {
    gas: streams.filter((row) => row.waste_type === 'gas').length,
    liquid: streams.filter((row) => row.waste_type === 'liquid').length,
    solid: streams.filter((row) => row.waste_type === 'solid').length,
  }

  return (
    <Space orientation="vertical" size={12} style={{ width: '100%' }}>
      <Alert
        type="info"
        showIcon
        title="三废清单"
        description="由评估根据物料与工艺描述推断，含建议处置方式；实际处置以环保部门要求为准。"
      />
      <Card size="small" styles={{ body: { padding: 0 } }}>
        <Table<SaWasteStream>
          size="small"
          rowKey="id"
          columns={columns}
          dataSource={[...streams].sort((a, b) => a.sort_order - b.sort_order)}
          pagination={false}
        />
      </Card>
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        共 {streams.length} 项：废气 {counts.gas} · 废液 {counts.liquid} · 废固 {counts.solid}
        （按工艺描述识别出的工序推断；产生量为量级估算）
      </Typography.Text>
    </Space>
  )
}
