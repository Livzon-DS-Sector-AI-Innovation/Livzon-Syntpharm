'use client'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button, Drawer, Empty, Select, Space, Spin, Tag, Tooltip } from 'antd'
import { DiffOutlined, ReloadOutlined } from '@ant-design/icons'
import { compareDeviationAiAnalysis, listDeviationAiAnalysisRecords } from '@/actions/quality'
import { useAppError } from '@/components/common/AppErrorProvider'
import { queryKeys } from '@/lib/query/keys'
import type { DeviationAiAnalysisCompare, DeviationAiAnalysisRecord } from '@/types/quality'

interface AiAnalysisHistoryDrawerProps {
  open: boolean
  ledgerId: string
  onClose: () => void
}

const TYPE_OPTIONS = [
  { value: 'logic', label: '逻辑完整性' },
  { value: 'regulation', label: '法规符合性' },
  { value: 'proofread', label: '错别字校对' },
]

const TYPE_COLORS: Record<string, string> = {
  logic: 'blue',
  regulation: 'purple',
  proofread: 'gold',
}

/**
 * AI 分析记录抽屉：历次分析按时间倒序留痕，可任选两条对比（新增 / 已整改 / 仍存在），
 * 可按文档版本切换查看。记录永久保留，不覆盖。
 */
export function AiAnalysisHistoryDrawer({ open, ledgerId, onClose }: AiAnalysisHistoryDrawerProps) {
  const { message } = useAppError()
  const [analysisType, setAnalysisType] = useState<string | undefined>()
  const [version, setVersion] = useState<number | undefined>()
  const [selected, setSelected] = useState<string[]>([])
  const [compare, setCompare] = useState<DeviationAiAnalysisCompare | null>(null)
  const [comparing, setComparing] = useState(false)

  const { data, error, isFetching, isLoading, refetch } = useQuery({
    queryKey: queryKeys.deviationAiAnalysisRecords(ledgerId, analysisType, version),
    queryFn: async () => {
      const result = await listDeviationAiAnalysisRecords(ledgerId, {
        page_size: 50,
        analysis_type: analysisType,
        document_version: version,
      })
      if (result.code !== 200 || !result.data) {
        throw new Error(result.message || '分析记录加载失败')
      }
      return result.data
    },
    enabled: open,
  })

  const items = data?.items ?? []

  const toggleSelect = (id: string) => {
    setCompare(null)
    setSelected((prev) => {
      if (prev.includes(id)) return prev.filter((item) => item !== id)
      if (prev.length >= 2) return [prev[1], id]
      return [...prev, id]
    })
  }

  const handleCompare = async () => {
    if (selected.length !== 2) {
      message.warning('请选择两条分析记录进行对比')
      return
    }
    setComparing(true)
    const result = await compareDeviationAiAnalysis(ledgerId, selected[0], selected[1])
    setComparing(false)
    if (result.code !== 200 || !result.data) {
      message.error(result.message || '对比失败')
      return
    }
    setCompare(result.data)
  }

  return (
    <Drawer
      open={open}
      onClose={onClose}
      size="min(880px, 96vw)"
      title="AI 分析记录"
      extra={
        <Space size={6} wrap>
          <Button size="small" icon={<ReloadOutlined />} onClick={() => void refetch()} loading={isFetching}>
            刷新
          </Button>
          <Button
            size="small"
            type="primary"
            icon={<DiffOutlined />}
            disabled={selected.length !== 2}
            loading={comparing}
            onClick={handleCompare}
          >
            对比所选
          </Button>
        </Space>
      }
    >
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Select
          allowClear
          size="small"
          placeholder="分析类型"
          style={{ width: 140 }}
          value={analysisType}
          onChange={setAnalysisType}
          options={TYPE_OPTIONS}
        />
        <Select
          allowClear
          size="small"
          placeholder="文档版本"
          style={{ width: 140 }}
          value={version}
          onChange={setVersion}
          options={(data?.versions ?? []).map((item) => ({ value: item, label: `第 ${item} 版` }))}
        />
        <span className="text-[length:var(--fs-caption)] text-[var(--color-stone,#a4a097)]">
          共 {data?.total ?? 0} 条 · 勾选两条可对比
        </span>
      </div>

      {isLoading && items.length === 0 ? (
        <div className="flex h-40 items-center justify-center">
          <Spin />
        </div>
      ) : error && items.length === 0 ? (
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description={error instanceof Error ? error.message : '分析记录加载失败'}
        />
      ) : items.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无分析记录" />
      ) : (
        <div className="flex flex-col gap-2">
          {items.map((record) => (
            <RecordCard
              key={record.id}
              record={record}
              checked={selected.includes(record.id)}
              onToggle={() => toggleSelect(record.id)}
            />
          ))}
        </div>
      )}

      {compare && <ComparePanel data={compare} />}
    </Drawer>
  )
}

function RecordCard({
  record,
  checked,
  onToggle,
}: {
  record: DeviationAiAnalysisRecord
  checked: boolean
  onToggle: () => void
}) {
  const [expanded, setExpanded] = useState(false)
  const issueCount = record.result.issues?.length ?? 0
  return (
    <div
      className={`cursor-pointer rounded-md border px-3 py-2 transition ${
        checked
          ? 'border-[var(--color-brand,#1f6feb)] bg-[#f3f7ff]'
          : 'border-[var(--color-hairline,#e5e3df)] bg-white hover:border-[#c9c5bd]'
      }`}
      onClick={onToggle}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Tag color={TYPE_COLORS[record.analysis_type] ?? 'default'}>{record.analysis_type_label}</Tag>
        <span className="text-[length:var(--fs-body)] font-medium text-[var(--color-ink,#1a1a1a)]">
          {new Date(record.created_at).toLocaleString('zh-CN', { hour12: false })}
        </span>
        <span className="text-[length:var(--fs-caption)] text-[var(--color-slate,#5d5b54)]">
          {record.actor_name || '-'} · {record.document_version ? `第 ${record.document_version} 版` : '无版本'}
          {record.document_name ? ` · ${record.document_name}` : ''}
        </span>
        {issueCount > 0 && <Tag color="volcano">{issueCount} 个问题</Tag>}
        {checked && <Tag color="blue">已选</Tag>}
      </div>
      <p className={`mt-1 text-[length:var(--fs-caption)] text-[var(--color-slate,#5d5b54)] ${expanded ? '' : 'line-clamp-2'}`}>
        {record.result.description || record.result.reason || '（无结论摘要）'}
      </p>
      {expanded && (
        <div className="mt-2 space-y-2 border-t border-[var(--color-hairline,#e5e3df)] pt-2 text-[length:var(--fs-caption)] leading-relaxed">
          {[
            ['偏差描述复核', record.result.description],
            ['可能原因', record.result.reason],
            ['风险评估', record.result.risk_assessment],
            ['CAPA 建议', record.result.capa_suggestion],
          ].map(([label, value]) => (
            <div key={label}>
              <span className="font-medium">{label}：</span>
              <span className="whitespace-pre-wrap">{value || '（空）'}</span>
            </div>
          ))}
          {(record.result.issues ?? []).length > 0 && (
            <div>
              <span className="font-medium">问题清单：</span>
              {(record.result.issues ?? []).map((issue, index) => (
                <div key={`${issue.quote}-${index}`} className="pl-3">
                  · 「{issue.quote}」{issue.suggestion ? ` → ${issue.suggestion}` : ''}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      <button
        type="button"
        className="mt-1 text-[length:var(--fs-caption)] text-[#1f6feb]"
        onClick={(event) => {
          event.stopPropagation()
          setExpanded((prev) => !prev)
        }}
      >
        {expanded ? '收起详情' : '查看详情'}
      </button>
    </div>
  )
}

function ComparePanel({ data }: { data: DeviationAiAnalysisCompare }) {
  return (
    <div className="mt-5 rounded-md border border-[var(--color-hairline,#e5e3df)] bg-[#faf9f7] p-3">
      <div className="mb-2 text-[length:var(--fs-body)] font-semibold text-[var(--color-ink,#1a1a1a)]">
        对比：{data.base_label} → {data.target_label}
      </div>
      <Group title="新增问题" color="volcano" items={data.added} />
      <Group title="已整改" color="green" items={data.resolved} />
      <Group title="仍存在" color="gold" items={data.persisting} />
      {(data.field_diff ?? []).length > 0 && (
        <div className="mt-2">
          <div className="mb-1 text-[length:var(--fs-caption)] font-medium text-[var(--color-slate,#5d5b54)]">结论差异</div>
          {(data.field_diff ?? []).map((item) => (
            <div key={item.field} className="mb-1 text-[length:var(--fs-caption)] leading-relaxed">
              <span className="font-medium">{item.field}：</span>
              <span className="text-[#a8071a]">{item.base || '（空）'}</span>
              <span className="mx-1">→</span>
              <span className="text-[#237804]">{item.target || '（空）'}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function Group({
  title,
  color,
  items,
}: {
  title: string
  color: string
  items: DeviationAiAnalysisCompare['added'] | undefined
}) {
  if (!items || items.length === 0) return null
  return (
    <div className="mb-2">
      <div className="mb-1 flex items-center gap-2">
        <Tag color={color}>{title}</Tag>
        <span className="text-[length:var(--fs-caption)] text-[var(--color-stone,#a4a097)]">{items.length} 项</span>
      </div>
      {items.map((issue, index) => (
        <div key={`${issue.quote}-${index}`} className="mb-1 text-[length:var(--fs-caption)] leading-relaxed">
          <Tooltip title={issue.suggestion || undefined}>
            <span className="font-medium">「{issue.quote}」</span>
          </Tooltip>
          {issue.suggestion && (
            <span className="text-[var(--color-slate,#5d5b54)]">：{issue.suggestion}</span>
          )}
        </div>
      ))}
    </div>
  )
}

export default AiAnalysisHistoryDrawer