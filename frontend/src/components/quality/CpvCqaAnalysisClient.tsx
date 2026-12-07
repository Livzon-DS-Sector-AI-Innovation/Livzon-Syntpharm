'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import {
  fetchCqaAnalysisServer,
  fetchCqaChipsServer,
  generateCqaAiAnalysisServer,
} from '@/actions/quality-cpv'
import { CpvCqaQualTable } from '@/components/quality/CpvCqaQualTable'
import { CpvCqaStageTable } from '@/components/quality/CpvCqaStageTable'
import { CpvCqaTrendChart } from '@/components/quality/CpvCqaTrendChart'
import { buildAiParagraphs, exportCqaReport } from '@/lib/cpv/cqa-report'
import type { CpvCqaAiAnalysis, CpvCqaAnalysis, CpvCqaChipsData, CpvCqaItem } from '@/types/quality-cpv'

interface CpvCqaAnalysisClientProps {
  productId: string
  productName: string
  standards: string[]
  initialStandard: string
  initialChips: CpvCqaChipsData
  initialAnalysis: CpvCqaAnalysis
}

const GRADE_STYLE: Record<string, string> = {
  优: 'bg-[#E9F7EF] text-[#1E8E5A] border-[#BFE6D2]',
  良: 'bg-[#EDF9F2] text-[#2E9E6B] border-[#C5EBD6]',
  一般: 'bg-[#FBF6DE] text-[#9A7B0A] border-[#EDE0A8]',
  需改进: 'bg-[#FDF3E7] text-[#D97A0B] border-[#F3D9B4]',
  不足: 'bg-[#FDECEA] text-[#D64545] border-[#F5CDC8]',
  不评级: 'bg-[#F3F4F6] text-[#9CA3AF] border-[#E5E7EB]',
}

function fmt(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—'
  return String(Math.round(value * 100) / 100)
}

export function CpvCqaAnalysisClient({
  productId,
  productName,
  standards,
  initialStandard,
  initialChips,
  initialAnalysis,
}: CpvCqaAnalysisClientProps) {
  const [standard, setStandard] = useState(initialStandard)
  const [chipsData, setChipsData] = useState(initialChips)
  const [chipName, setChipName] = useState(initialAnalysis.cqa_name)
  const [itemId, setItemId] = useState(initialAnalysis.item.id)
  const [analysis, setAnalysis] = useState(initialAnalysis)
  const [filters, setFilters] = useState({ bf: '', bt: '', df: '', dt: '' })
  const [aiResult, setAiResult] = useState<CpvCqaAiAnalysis | null>(null)
  const [aiBusy, setAiBusy] = useState(false)
  const [aiError, setAiError] = useState<string | null>(null)

  // 切换考察项或筛选后，旧的 AI 文本不再适用。
  // 这里是在重置派生状态（清掉上一个考察项的 AI 结果），不是同步外部系统，
  // 因此允许在 effect 内同步 setState。
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setAiResult(null)
    setAiError(null)
  }, [chipName, itemId, standard, filters])

  // 导出与页面筛选完全一致；不填筛选即导出该考察项全部批次
  const exportHref = useMemo(() => {
    const params = new URLSearchParams()
    if (chipName) params.set('cqa_name', chipName)
    // 必须用标准 UUID：standard 是页签上的代码（ChP/USP），直接传会导致后端 422
    if (chipsData.standard_id) params.set('standard_id', chipsData.standard_id)
    if (filters.bf) params.set('batch_from', filters.bf)
    if (filters.bt) params.set('batch_to', filters.bt)
    if (filters.df) params.set('date_from', filters.df)
    if (filters.dt) params.set('date_to', filters.dt)
    return `/api/v1/quality/cpv/products/${productId}/cqa/export?${params.toString()}`
  }, [chipName, chipsData.standard_id, filters, productId])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const activeChip = chipsData.chips.find((chip) => chip.name === chipName) ?? chipsData.chips[0]
  // 按「当前选中的子项」判断：初检/复检/可见异物判定这类带子列的文字项走表格，
  // 不溶性微粒这类纯数值项才出趋势图
  const hasNumeric = (analysis.series ?? []).some((point) => point.value !== null)
  const isQuant = analysis.item.is_quant && hasNumeric && !analysis.item.sub_label
  const stats = analysis.stats
  // 有子列的项目（如可见异物的初检/复检）用「大表头 + 子列」渲染，与质量检验台账一致
  const hasStages = (analysis.qual_items ?? []).some((item) => item.sub_label)

  const ruleParagraphs = useMemo(() => buildAiParagraphs(analysis), [analysis])
  const paragraphs = aiResult?.paragraphs?.length ? aiResult.paragraphs : ruleParagraphs
  const filterText = buildFilterText(filters, analysis.batch_count)

  async function handleGenerateAi() {
    if (aiBusy) return
    setAiBusy(true)
    setAiError(null)
    try {
      const data = await generateCqaAiAnalysisServer(productId, {
        cqa_name: chipName,
        standard_id: chipsData.standard_id,
        item_id: itemId || null,
        batch_from: filters.bf || undefined,
        batch_to: filters.bt || undefined,
        date_from: filters.df || undefined,
        date_to: filters.dt || undefined,
      })
      setAiResult(data)
    } catch (err) {
      console.error(err)
      setAiError('AI 分析生成失败，已显示规则分析结果')
    } finally {
      setAiBusy(false)
    }
  }

  async function load(next: {
    standard?: string
    chipName?: string
    itemId?: string
    filters?: typeof filters
  }) {
    const nextChip = next.chipName ?? chipName
    const nextItem = next.itemId ?? itemId
    const nextFilters = next.filters ?? filters
    setLoading(true)
    setError('')
    try {
      let chips = chipsData
      if (next.standard && next.standard !== standard) {
        chips = await fetchCqaChipsServer(productId)
        setChipsData(chips)
      }
      const targetChip = chips.chips.find((chip) => chip.name === nextChip) ?? chips.chips[0]
      const targetItem = targetChip?.items.find((item) => item.id === nextItem) ?? targetChip?.items[0]
      const result = await fetchCqaAnalysisServer(productId, {
        cqa_name: targetChip.name,
        standard_id: chips.standard_id,
        item_id: targetItem?.id,
        batch_from: nextFilters.bf || undefined,
        batch_to: nextFilters.bt || undefined,
        date_from: nextFilters.df || undefined,
        date_to: nextFilters.dt || undefined,
      })
      setAnalysis(result)
      setChipName(result.cqa_name)
      setItemId(result.item.id)
    } catch (err) {
      console.error(err)
      setError(err instanceof Error ? err.message : '分析失败，请稍后重试')
    } finally {
      setLoading(false)
    }
  }

  function changeStandard(nextStandard: string) {
    setStandard(nextStandard)
    // 换标准后原 itemId 不再适用，清空让后端重新选默认子项
    void load({ standard: nextStandard, itemId: '' })
  }

  function changeChip(name: string) {
    void load({ chipName: name, itemId: '' })
  }

  function changeItem(id: string) {
    void load({ itemId: id })
  }

  function clearFilters() {
    const empty = { bf: '', bt: '', df: '', dt: '' }
    setFilters(empty)
    void load({ filters: empty })
  }

  return (
    // 桌面端：整页绑定视口高度，各区块按比例分配，结果表在卡片内部滚动，页面本身不滚
    <div className="space-y-2 md:flex md:h-[calc(100dvh-112px)] md:min-h-[680px] md:flex-col md:gap-2 md:space-y-0 md:overflow-y-auto">
      <header className="flex flex-wrap items-end justify-between gap-2 md:shrink-0">
        <div>
          <nav className="mb-1 flex items-center gap-1.5 text-[11px] text-[#9CA3AF]">
            <Link href="/quality/cpv" className="font-semibold text-[#4F46C9] hover:opacity-75">
              持续工艺确认
            </Link>
            <span>›</span>
            <Link href={`/quality/cpv/${productId}`} className="font-semibold text-[#4F46C9] hover:opacity-75">
              {productName}
            </Link>
            <span>›</span>
            <b className="text-[#6B7280]">CQA 参数</b>
          </nav>
          <h1 className="flex items-center gap-2 text-[18px] font-extrabold tracking-tight text-[#1F2937]">
            <span className="h-[18px] w-1 rounded-sm bg-gradient-to-b from-[#4F46C9] to-[#7C72F0]" />
            {productName} · CQA 参数
          </h1>
        </div>
        <div className="flex items-center gap-2.5">
          <div className="inline-flex gap-0.5 rounded-[11px] border border-[#E9EAF2] bg-white p-[3px] shadow-sm">
            {standards.map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => changeStandard(code)}
                className={`h-[31px] cursor-pointer rounded-lg px-4 text-[12.5px] font-bold tracking-[0.03em] ${
                  code === standard ? '!text-white' : 'text-[#6B7280] hover:text-[#4F46C9]'
                }`}
                style={
                  code === standard
                    ? { background: 'linear-gradient(135deg,#4F46C9,#6D64E8)', color: '#ffffff' }
                    : undefined
                }
              >
                {code}
              </button>
            ))}
          </div>
          <a
            href={exportHref}
            className="inline-flex h-9 items-center rounded-[10px] border border-[#E9EAF2] bg-white px-4 text-[13px] font-semibold text-[#6B7280] transition-colors hover:border-[#C9C3F2] hover:text-[#4F46C9]"
            title="导出当前筛选范围内的 CQA 明细（批号、生产日期、各检验项目）"
          >
            导出 Excel
          </a>
          <button
            type="button"
            onClick={() => exportCqaReport(analysis, productName, filterText, aiResult?.paragraphs)}
            className="h-9 cursor-pointer rounded-[10px] px-4 text-[13px] font-semibold !text-white"
            style={{ background: 'linear-gradient(135deg,#5B54D1,#4F46C9)', color: '#ffffff' }}
          >
            导出分析报告
          </button>
        </div>
      </header>

      <section className="rounded-[14px] border border-[#E9EAF2] bg-white px-4 py-2.5 shadow-sm md:shrink-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-0.5 text-[10.5px] font-bold tracking-[0.1em] text-[#9CA3AF]">CQA</span>
          {chipsData.chips.map((chip) => {
            // 设计稿：全部子项都是文字结论时用虚线灰态区分（定性项目），有数值项则用紫色实线
            const hasQuant = chip.items.some((item) => item.is_quant)
            const active = chip.name === chipName
            // 选中：紫边 + 紫字（无底色）；未选中：浅灰字 + 浅灰边；定性项用虚线边框区分
            return (
              <button
                key={chip.name}
                type="button"
                onClick={() => changeChip(chip.name)}
                className={`inline-flex h-[30px] cursor-pointer items-center gap-1.5 rounded-lg border bg-white px-3 text-[12.5px] font-semibold transition-all ${
                  hasQuant ? '' : 'border-dashed'
                }`}
                style={{
                  color: active ? '#4F46C9' : '#9CA3AF',
                  borderColor: active ? '#4F46C9' : hasQuant ? '#E9EAF2' : '#D8DAE2',
                }}
              >
                {chip.name}
                {(() => {
                  // 角标按逻辑考察项计（初检/复检各算一项），不按物理列数
                  const count = groupChipItems(chip.items).length
                  if (count <= 1) return null
                  return (
                    <span className="text-[9.5px] font-bold" style={{ color: active ? '#4F46C9' : '#9CA3AF' }}>
                      {count}
                    </span>
                  )
                })()}
              </button>
            )
          })}
        </div>

        {activeChip && groupChipItems(activeChip.items).length > 1 && (
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            {groupChipItems(activeChip.items).map((group) => {
              const selected = group.items.some((item) => item.id === itemId)
              return (
                <button
                  key={group.items[0].id}
                  type="button"
                  onClick={() => changeItem(group.items[0].id)}
                  className="h-[26px] max-w-[220px] cursor-pointer truncate rounded-[7px] border border-dashed bg-white px-2.5 text-[12px] font-semibold transition-all"
                  style={{
                    color: selected ? '#4F46C9' : '#9CA3AF',
                    borderColor: selected ? '#4F46C9' : '#D8DAE2',
                  }}
                  title={group.label}
                >
                  {group.label}
                </button>
              )
            })}
          </div>
        )}

        <div className="mt-2 flex flex-nowrap items-center gap-3 overflow-x-auto border-t border-dashed border-[#EFEDF8] pb-1 pt-2">
          <Field label="批号范围">
            <input
              value={filters.bf}
              onChange={(event) => setFilters({ ...filters, bf: event.target.value })}
              onBlur={() => load({})}
              placeholder="起始批号"
              className="h-[32px] w-[108px] rounded-lg border border-[#E9EAF2] px-2.5 text-[12px] outline-none focus:border-[#4F46C9]"
            />
            <span className="flex-none text-[#9CA3AF]">—</span>
            <input
              value={filters.bt}
              onChange={(event) => setFilters({ ...filters, bt: event.target.value })}
              onBlur={() => load({})}
              placeholder="结束批号"
              className="h-[32px] w-[108px] rounded-lg border border-[#E9EAF2] px-2.5 text-[12px] outline-none focus:border-[#4F46C9]"
            />
          </Field>
          <Field label="生产日期范围">
            <input
              type="date"
              value={filters.df}
              onChange={(event) => {
                const next = { ...filters, df: event.target.value }
                setFilters(next)
                void load({ filters: next })
              }}
              className="h-[32px] w-[124px] rounded-lg border border-[#E9EAF2] px-2 text-[12px] outline-none focus:border-[#4F46C9]"
            />
            <span className="flex-none text-[#9CA3AF]">—</span>
            <input
              type="date"
              value={filters.dt}
              onChange={(event) => {
                const next = { ...filters, dt: event.target.value }
                setFilters(next)
                void load({ filters: next })
              }}
              className="h-[32px] w-[124px] rounded-lg border border-[#E9EAF2] px-2 text-[12px] outline-none focus:border-[#4F46C9]"
            />
          </Field>
          <button
            type="button"
            onClick={clearFilters}
            className="h-[32px] flex-none cursor-pointer rounded-[10px] border border-[#E9EAF2] bg-white px-3 text-[12px] font-semibold text-[#6B7280] hover:border-[#C9C3F2] hover:text-[#4F46C9]"
          >
            清除筛选
          </button>
          <span className="ml-auto shrink-0 whitespace-nowrap text-xs font-semibold text-[#9CA3AF]">
            共 {analysis.batch_count} 批参与分析
          </span>
        </div>
      </section>

      {analysis.missing_date_count > 0 && (
        <div className="rounded-lg border border-[#EDE0A8] bg-[#FBF6DE] px-3.5 py-2 text-[12px] text-[#9A7B0A]">
          部分历史批次未维护生产日期（{analysis.missing_date_count} 批），已按批号排序参与分析。
        </div>
      )}

      {error && <div className="rounded-lg bg-red-50 px-3.5 py-2 text-xs text-red-600">{error}</div>}

      {loading && <div className="rounded-lg bg-[#F8F7FE] px-3.5 py-2 text-xs text-[#6B7280]">分析中…</div>}

      {isQuant ? (
        <section className="grid grid-cols-2 gap-2 md:shrink-0 min-[1200px]:grid-cols-[repeat(6,1fr)_1.6fr]">
          <Kpi label="样本数量" value={stats?.sample_count ?? 0} unit="批" />
          <Kpi label="最小值" value={fmt(stats?.minimum)} unit={analysis.item.unit ?? ''} />
          <Kpi label="最大值" value={fmt(stats?.maximum)} unit={analysis.item.unit ?? ''} />
          <Kpi label="中位数" value={fmt(stats?.median)} unit={analysis.item.unit ?? ''} />
          <Kpi label="平均值" value={fmt(stats?.mean)} unit={analysis.item.unit ?? ''} />
          <Kpi label="标准差" value={fmt(stats?.std_dev)} unit={analysis.item.unit ?? ''} />
          <div
            className="col-span-2 flex h-[40px] items-center gap-3 rounded-[10px] border border-[#E4E1FA] bg-gradient-to-br from-[#F8F7FE] to-[#EFEDFD] px-3 min-[1200px]:col-span-1"
            title={stats?.grade_reason ?? undefined}
          >
            <span className="flex items-baseline gap-1">
              <span className="text-[11px] font-bold tracking-[0.06em] text-[#8B84C9]">Cp</span>
              <span className="text-[18px] font-extrabold leading-none text-[#4F46C9]">
                {stats?.cp === null || stats?.cp === undefined ? '—' : fmt(stats.cp)}
              </span>
            </span>
            <span className="flex items-baseline gap-1">
              <span className="text-[11px] font-bold tracking-[0.06em] text-[#8B84C9]">Cpk</span>
              <span className="text-[18px] font-extrabold leading-none text-[#4F46C9]">
                {stats?.cpk === null || stats?.cpk === undefined ? '—' : fmt(stats.cpk)}
              </span>
            </span>
            <span
              className={`ml-auto flex-none rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold ${
                GRADE_STYLE[stats?.grade ?? '不评级'] ?? GRADE_STYLE['不评级']
              }`}
            >
              {stats?.grade ?? '不评级'}
            </span>
          </div>
        </section>
      ) : null}

      <section
        className={`rounded-[14px] border border-[#E9EAF2] bg-white shadow-sm ${
          isQuant
            ? 'md:shrink-0'
            : 'md:flex md:min-h-0 md:flex-1 md:flex-col md:overflow-hidden'
        }`}
      >
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E9EAF2] px-4 py-2 md:shrink-0">
          <h2 className="flex items-center gap-1.5 text-[13px] font-extrabold text-[#1F2937]">
            <span className="h-3 w-1 rounded-sm bg-gradient-to-b from-[#4F46C9] to-[#7C72F0]" />
            {isQuant ? `${analysis.item.name} 趋势图${analysis.item.unit ? `（${analysis.item.unit}）` : ''}` : '定性项批次汇总'}
          </h2>
          {isQuant && (
            <div className="flex flex-wrap items-center gap-3 text-[10.5px] text-[#6B7280]">
              <Legend color="#D64545" label="法定限 USL / LSL" />
              <Legend color="#C9A227" label="内控限" />
              <Legend color="#9B96C4" label="均值" solid />
              <Legend color="#4F46C9" label="批次值" solid />
            </div>
          )}
        </header>
        {isQuant ? (
          <div id="cqa-chart-svg" className="md:shrink-0">
            <CpvCqaTrendChart item={analysis.item} series={analysis.series ?? []} stats={stats} />
          </div>
        ) : (
          <div className="md:flex md:min-h-0 md:flex-1 md:flex-col">
            {hasStages ? (
              <CpvCqaStageTable
                items={analysis.qual_items ?? analysis.items}
                rows={analysis.qual_rows ?? []}
                selectedItemId={analysis.item.id}
              />
            ) : (
              <CpvCqaQualTable
                items={analysis.qual_items?.length ? analysis.qual_items : analysis.items}
                rows={analysis.qual_rows ?? []}
                selectedItemId={analysis.item.id}
              />
            )}
          </div>
        )}
      </section>

      {/* 定性项没有趋势与能力分析，不占 AI 卡的位置，把空间完整让给结果表 */}
      {isQuant && (
      <section className="rounded-[14px] border border-[#E4E1FA] bg-gradient-to-br from-[#FBFAFF] to-[#F4F2FE] px-4 py-3 shadow-sm md:shrink-0">
        <div className="mb-1.5 flex shrink-0 items-center gap-2">
          <span
            className="flex h-[26px] w-[26px] items-center justify-center rounded-[8px] text-[12px] text-white"
            style={{ background: 'linear-gradient(135deg,#5B54D1,#7C72F0)' }}
          >
            ✦
          </span>
          <h2 className="text-[14px] font-extrabold text-[#1F2937]">AI 趋势分析</h2>
          <span className="rounded-full border border-[#DDD8F8] bg-white px-2.5 py-0.5 text-[10px] font-bold tracking-[0.06em] text-[#8B84C9]">
            {aiResult?.source === 'llm' ? '大模型生成 · 需人工复核' : '规则分析 · 需人工复核'}
          </span>
          <button
            type="button"
            onClick={() => void handleGenerateAi()}
            disabled={aiBusy}
            className="ml-auto cursor-pointer rounded-[10px] px-3.5 py-1.5 text-[12.5px] font-semibold !text-white disabled:cursor-wait disabled:opacity-70"
            style={{ background: 'linear-gradient(135deg,#5B54D1,#4F46C9)', color: '#ffffff' }}
          >
            {aiBusy ? '大模型分析中…' : aiResult?.source === 'llm' ? '重新分析' : 'AI 深度分析'}
          </button>
        </div>
        {(aiResult?.degraded || aiError) && (
          <p className="mb-1.5 rounded-[8px] border border-[#F3E2C7] bg-[#FDF6EC] px-2.5 py-1 text-[11px] text-[#B26B00]">
            {aiResult?.reason ?? aiError}
          </p>
        )}
        {/* 整块白底面板，段落之间只留间距，不再每段单独成卡 */}
        {/* 保留四段结构便于分块阅读，但行距与段距收紧；不设高度上限，避免末尾被截断 */}
        <div id="cqa-ai-body">
          <div className="space-y-1 rounded-[10px] border border-[#EDEBFA] bg-white/80 px-3.5 py-2.5 text-[13px] leading-[1.6] text-[#3A3F55]">
            {paragraphs.filter(Boolean).map((text, index) => (
              <p key={index}>{text}</p>
            ))}
          </div>
        </div>
        <div className="mt-2 flex shrink-0 items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={() => void load({})}
            className="ml-auto cursor-pointer rounded-[10px] border border-[#E9EAF2] bg-white px-3.5 py-1.5 text-[13px] font-semibold text-[#6B7280] hover:border-[#C9C3F2] hover:text-[#4F46C9]"
          >
            重新生成
          </button>
        </div>
      </section>
      )}
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  // 横向排布：标签在左、输入在右，整条筛选压成一行
  return (
    <div className="flex flex-none items-center gap-2">
      <label className="whitespace-nowrap text-[10.5px] font-bold tracking-[0.1em] text-[#9CA3AF]">{label}</label>
      <div className="flex items-center gap-2">{children}</div>
    </div>
  )
}

function Kpi({ label, value, unit }: { label: string; value: string | number; unit?: string }) {
  return (
    <div className="cpv-rise flex h-[40px] items-end justify-between gap-2 rounded-[10px] border border-[#E9EAF2] bg-white px-3 pb-[6px] pt-0 shadow-sm">
      <span className="whitespace-nowrap pb-[1px] text-[12px] font-bold tracking-[0.06em] text-[#9CA3AF]">{label}</span>
      <span className="cpv-num whitespace-nowrap text-[20px] font-extrabold leading-none tracking-tight text-[#1F2937]">
        {value}
        {unit && <small className="ml-0.5 text-[11px] font-semibold text-[#9CA3AF]">{unit}</small>}
      </span>
    </div>
  )
}

function Legend({ color, label, solid }: { color: string; label: string; solid?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <i
        className="inline-block w-4 rounded-sm"
        style={{ borderTop: `2.5px ${solid ? 'solid' : 'dashed'} ${color}` }}
      />
      {label}
    </span>
  )
}

function groupChipItems(items: CpvCqaItem[]): Array<{ label: string; items: CpvCqaItem[] }> {
  // 按逻辑考察项折叠：初检、复检各算一项；其余（可见异物判定、不溶性微粒≥10μm/≥25μm）各一项
  const groups: Array<{ label: string; items: CpvCqaItem[] }> = []
  for (const stage of ['初检', '复检']) {
    const members = items.filter((item) => item.stage === stage).sort((a, b) => a.sort_order - b.sort_order)
    if (members.length > 0) {
      groups.push({ label: stage, items: members })
    }
  }
  for (const item of items.filter((entry) => !entry.stage).sort((a, b) => a.sort_order - b.sort_order)) {
    // 同名项目（溶液颜色的「色系」「标准」）优先用子列名，避免页签重名
    groups.push({ label: item.sub_label ?? item.name, items: [item] })
  }
  return groups
}

function buildFilterText(filters: { bf: string; bt: string; df: string; dt: string }, count: number): string {
  const parts: string[] = []
  if (filters.bf || filters.bt) parts.push(`批号 ${filters.bf || '…'} ～ ${filters.bt || '…'}`)
  if (filters.df || filters.dt) parts.push(`生产日期 ${filters.df || '…'} ～ ${filters.dt || '…'}`)
  parts.push(`样本 ${count} 批`)
  return parts.join(' ｜ ')
}
