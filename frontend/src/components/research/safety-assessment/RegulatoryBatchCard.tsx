'use client'

/**
 * 批量检查卡片：一次算出「反应 × 清单」的命中矩阵。
 *
 * 原系统的 check-batch 只是"一次查一批 CAS"（解决限流），没有汇总视图；
 * 这里补上跨反应/跨项目的总览，并能导出 CSV 直接给评审。
 */

import { useState } from 'react'
import { Alert, Button, Card, Select, Space, Table, Tag } from 'antd'
import { useAppError } from '@/components/common/AppErrorProvider'
import { DownloadOutlined, ThunderboltOutlined } from '@ant-design/icons'
import {
  runRegulatoryBatchAction,
} from '@/actions/research/safety-assessment'
import type { SaRegulatoryBatchResult } from '@/types/research/safety-assessment'

interface RegulatoryBatchCardProps {
  projects: { id: string; name: string }[]
}

const ALL = '__all__'

type BatchRow = NonNullable<SaRegulatoryBatchResult['rows']>[number]

export function RegulatoryBatchCard({ projects }: RegulatoryBatchCardProps) {
  const { message } = useAppError()
  const [scope, setScope] = useState<string>(ALL)
  const [running, setRunning] = useState(false)
  const [result, setResult] = useState<SaRegulatoryBatchResult | null>(null)

  async function run() {
    setRunning(true)
    try {
      const outcome = await runRegulatoryBatchAction(scope === ALL ? null : scope)
      if (!outcome.ok) {
        message.error(outcome.message ?? '操作失败')
        return
      }
      setResult(outcome.result)
      const rows = outcome.result.rows ?? []
      const hit = rows.filter((row) => row.total > 0).length
      message.success(`检查完成：${rows.length} 个反应，其中 ${hit} 个命中管制物质`)
    } finally {
      setRunning(false)
    }
  }

  function exportCsv() {
    if (!result) return
    const lists = result.lists ?? []
    const rows = result.rows ?? []
    const header = ['步骤', '反应名称', ...lists.map((item) => item.name), '合计']
    const lines = [header.join(',')]
    for (const row of rows) {
      const counts = lists.map((item) => row.counts?.[item.id] ?? 0)
      lines.push([`第${row.step_no}步`, row.step_name, ...counts, row.total].map(csvCell).join(','))
    }
    const blob = new Blob([`\ufeff${lines.join('\n')}`], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `法规批量检查-${new Date().toISOString().slice(0, 10)}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  const columns = [
    {
      title: '步骤',
      dataIndex: 'step_no',
      width: 80,
      render: (value: number) => `第${value}步`,
    },
    { title: '反应名称', dataIndex: 'step_name', width: 160 },
    ...(result?.lists ?? []).map((item) => ({
      title: item.name,
      key: item.id,
      width: 120,
      render: (_: unknown, row: BatchRow) => {
        const count = row.counts?.[item.id] ?? 0
        if (!count) return <span style={{ color: 'var(--text-quaternary)' }}>—</span>
        return <Tag color="volcano">{count} 种</Tag>
      },
    })),
    {
      title: '命中 / 涉及物质',
      dataIndex: 'total',
      width: 130,
      render: (value: number, row: BatchRow) =>
        value ? (
          <span>
            <strong>{value}</strong> 条
            <span style={{ color: 'var(--text-tertiary)' }}> / {row.cas_count} 种</span>
          </span>
        ) : (
          <span style={{ color: 'var(--text-quaternary)' }}>0</span>
        ),
    },
  ]

  return (
    <Card
      size="small"
      title="批量检查（反应 × 清单）"
      extra={
        <Space>
          <Select
            size="small"
            value={scope}
            style={{ width: 220 }}
            onChange={setScope}
            options={[{ value: ALL, label: '全库（所有项目）' }, ...projects.map((p) => ({ value: p.id, label: p.name }))]}
          />
          <Button size="small" type="primary" icon={<ThunderboltOutlined />} loading={running} onClick={() => void run()}>
            开始检查
          </Button>
          <Button size="small" icon={<DownloadOutlined />} disabled={!result} onClick={exportCsv}>
            导出 CSV
          </Button>
        </Space>
      }
      styles={{ body: { padding: 12 } }}
    >
      {result ? (
        <>
          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 12 }}
            message={`检查范围：${scope === ALL ? '全库' : (projects.find((p) => p.id === scope)?.name ?? scope)} ｜ 反应 ${(result.rows ?? []).length} 个 ｜ 清单 ${(result.lists ?? []).length} 份`}
            description="各清单列的数字是该反应命中该清单的物质种类数（同一 CAS 只算一种）；最右列「N 条 / M 种」中，N = 物质×清单 的命中组合数，M = 涉及的物质种类数。命中依据是物料 CAS 号，CAS 缺失的物料不参与比对。"
          />
          <Table
            size="small"
            rowKey="reaction_id"
            dataSource={result.rows ?? []}
            columns={columns}
            pagination={false}
            scroll={{ x: 'max-content' }}
            expandable={{
              rowExpandable: (row) => (row.details ?? []).length > 0,
              expandedRowRender: (row) => (
                <Table
                  size="small"
                  rowKey={(item) => `${item.cas}-${item.list_id}`}
                  dataSource={row.details ?? []}
                  pagination={false}
                  columns={[
                    {
                      title: '物料',
                      dataIndex: 'materials',
                      width: 160,
                      render: (value: string[]) => (value ?? []).join('、'),
                    },
                    { title: 'CAS', dataIndex: 'cas', width: 110 },
                    { title: '清单', dataIndex: 'list_name', width: 180 },
                    { title: '条目', dataIndex: 'item' },
                    { title: '类别', dataIndex: 'category', width: 140, render: (v: string | null) => v || '—' },
                  ]}
                />
              ),
            }}
          />
        </>
      ) : (
        <Alert type="warning" showIcon message="还没有运行检查" description="选择范围后点「开始检查」，会按物料 CAS 号与所有启用中的清单比对。" />
      )}
    </Card>
  )
}

function csvCell(value: unknown): string {
  const text = String(value ?? '')
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}