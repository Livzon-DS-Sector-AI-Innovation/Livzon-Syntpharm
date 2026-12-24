'use client'

import { ErrorAlert } from '@/components/common/ErrorAlert'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import {
  fetchCqaAiAnalysisJobServer,
  fetchCqaAnalysisServer,
  fetchCqaChipsServer,
  generateCqaAiAnalysisServer,
} from '@/actions/quality-cpv'
import { useRouter } from 'next/navigation'
import { CpvAttachStandardDialog } from '@/components/quality/CpvAttachStandardDialog'
import { CpvCqaQualTable } from '@/components/quality/CpvCqaQualTable'
import { CpvCqaStageTable } from '@/components/quality/CpvCqaStageTable'
import { CpvCqaTrendChart } from '@/components/quality/CpvCqaTrendChart'
import { buildAiParagraphs, exportCqaReport } from '@/lib/cpv/cqa-report'
import type { CpvCqaAiAnalysis, CpvCqaAnalysis, CpvCqaChip, CpvCqaChipsData, CpvCqaItem } from '@/types/quality-cpv'

interface CpvCqaAnalysisClientProps {
  productId: string
  productName: string
  qcProductId: string | null
  standards: string[]
  initialStandard: string
  initialChips: CpvCqaChipsData
  initialAnalysis: CpvCqaAnalysis
}

const GRADE_STYLE: Record<string, string> = {
  优: 'bg-[var(--ok-50)] text-[var(--ok-600)] border-[var(--sem-success-bd)]',
  良: 'bg-[var(--ok-50)] text-[var(--ok-600)] border-[var(--sem-success-bd)]',
  一般: 'bg-[var(--sem-warning-bg)] text-[var(--warn-600)] border-[var(--sem-warning-bd)]',
  需改进: 'bg-[var(--sem-warning-bg)] text-[var(--warn-600)] border-[var(--sem-warning-bd)]',
  不足: 'bg-[var(--red-bg)] text-[var(--red)] border-[var(--red-border)]',
  不评级: 'bg-[var(--border-subtle)] text-[var(--text-tertiary)] border-[var(--border-default)]',
}

function fmt(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—'
  return String(Math.round(value * 100) / 100)
}

export function CpvCqaAnalysisClient({
  productId,
  productName,
  qcProductId,
  standards,
  initialStandard,
  initialChips,
  initialAnalysis,
}: CpvCqaAnalysisClientProps) {
  const router = useRouter()
  const [attachOpen, setAttachOpen] = useState(false)
  const [standard, setStandard] = useState(initialStandard)
  const [chipsData, setChipsData] = useState(initialChips)
  const [chipName, setChipName] = useState(initialAnalysis.cqa_name)
  const [itemId, setItemId] = useState(initialAnalysis.item.id)
  const [analysis, setAnalysis] = useState(initialAnalysis)
  // 草稿态：输入框绑定它，打字不发请求
  const [filters, setFilters] = useState({ bf: '', bt: '', df: '', dt: '' })
  // 生效态：请求参数与摘要都以它为准，点「确认筛选」才同步
  const [applied, setApplied] = useState({ bf: '', bt: '', df: '', dt: '' })
  const aiScopeKey = useMemo(
    () => JSON.stringify([chipName, itemId, standard, applied.bf, applied.bt, applied.df, applied.dt]),
    [chipName, itemId, standard, applied.bf, applied.bt, applied.df, applied.dt],
  )
  const [aiState, setAiState] = useState<{
    scopeKey: string
    result: CpvCqaAiAnalysis | null
    error: string | null
  }>({ scopeKey: '', result: null, error: null })
  const [aiBusy, setAiBusy] = useState(false)

  // 切换考察项或筛选后，aiScopeKey 变化，自动失效旧作用域下的 AI 文本与错误，无需 useEffect + setState
  const aiResult = aiState.scopeKey === aiScopeKey ? aiState.result : null
  const aiError = aiState.scopeKey === aiScopeKey ? aiState.error : null

  // 导出与页面筛选完全一致；不填筛选即导出该考察项全部批次
  const exportHref = useMemo(() => {
    const params = new URLSearchParams()
    if (chipName) params.set('cqa_name', chipName)
    // 必须用标准 UUID：standard 是页签上的代码（ChP/USP），直接传会导致后端 422
    if (chipsData.standard_id) params.set('standard_id', chipsData.standard_id)
    if (applied.bf) params.set('batch_from', applied.bf)
    if (applied.bt) params.set('batch_to', applied.bt)
    if (applied.df) params.set('date_from', applied.df)
    if (applied.dt) params.set('date_to', applied.dt)
    return `/api/v1/quality/cpv/products/${productId}/cqa/export?${params.toString()}`
  }, [chipName, chipsData.standard_id, applied, productId])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<unknown>(null)

  const activeChip = chipsData.chips.find((chip) => chip.name === chipName) ?? chipsData.chips[0]
  // 该标准下一项 CQA 都没勾：隐藏主体区，改显示空态提示
  const noCqa = chipsData.chips.length === 0

  /** 定量组：任一子项有数值；定性组：全部子项都是文字结论 */
  const { quantChips, qualChips } = useMemo(
    () => ({
      quantChips: chipsData.chips.filter((chip) => chip.items.some((item) => item.is_quant)),
      qualChips: chipsData.chips.filter((chip) => chip.items.every((item) => !item.is_quant)),
    }),
    [chipsData],
  )

  /** 用户选的分组，默认「定量」 */
  const [preferredGroup, setPreferredGroup] = useState<'quant' | 'qual'>('quant')
  // 实际生效的分组由数据推导：所选组为空时自动退到另一组，无需在 effect 里改 state
  const chipGroup: 'quant' | 'qual' =
    preferredGroup === 'quant'
      ? quantChips.length > 0 || qualChips.length === 0
        ? 'quant'
        : 'qual'
      : qualChips.length > 0 || quantChips.length === 0
        ? 'qual'
        : 'quant'
  /** 只渲染当前组的胶囊 */
  const CHIP_GROUPS = [
    ['quant', '定量', quantChips],
    ['qual', '定性', qualChips],
  ] as const
  const visibleChips = useMemo(
    () => (chipGroup === 'quant' ? quantChips : qualChips),
    [chipGroup, quantChips, qualChips],
  )

  /** 当前选中的父项是否在正在展示的分组里（切换分组的过渡帧不显示别组子项） */
  const activeChipInGroup = Boolean(
    activeChip && visibleChips.some((chip) => chip.name === activeChip.name),
  )
  const showChildTabs = activeChipInGroup && groupChipItems(activeChip?.items ?? []).length > 1


  // load 每次渲染都是新函数；用 ref 取最新一份，让 changeChip 成为稳定引用，
  // 这样下方 effect 可以如实声明依赖而不必用 eslint-disable 压告警。
  const loadRef = useRef(load)
  useEffect(() => {
    loadRef.current = load
  })
  const changeChip = useCallback((name: string) => {
    void loadRef.current({ chipName: name, itemId: '' })
  }, [])

  function switchChipGroup(next: 'quant' | 'qual') {
    const list = next === 'quant' ? quantChips : qualChips
    if (list.length === 0) return
    setPreferredGroup(next)
    // 当前选中项不在新组时跳到该组首项，避免「选中了却看不见」
    if (!list.some((chip) => chip.name === chipName)) void changeChip(list[0].name)
  }

  // 数据变化（换品种/标准）后选中项可能已失效，补一次选中；改 state 由 changeChip 内部完成
  useEffect(() => {
    if (chipsData.chips.length === 0 || visibleChips.length === 0) return
    if (!visibleChips.some((chip) => chip.name === chipName)) changeChip(visibleChips[0].name)
  }, [chipsData.chips.length, visibleChips, chipName, changeChip])

  /** 考察项胶囊：定量实线、定性虚线，选中态两者一致（紫边紫字） */
  function renderChip(chip: CpvCqaChip) {
    const hasQuant = chip.items.some((item) => item.is_quant)
    const active = chip.name === chipName
    const count = groupChipItems(chip.items).length
    return (
      <button
        key={chip.name}
        type="button"
        onClick={() => changeChip(chip.name)}
        className={`inline-flex h-[30px] cursor-pointer items-center gap-1.5 rounded-lg border bg-white px-3 text-[12.5px] font-semibold transition-all ${
          hasQuant ? '' : 'border-dashed'
        }`}
        style={{
          color: active ? 'var(--brand-primary)' : 'var(--text-tertiary)',
          borderColor: active ? 'var(--brand-primary)' : hasQuant ? 'var(--border-default)' : 'var(--border-default)',
        }}
      >
        {chip.name}
        {count > 1 && (
          <span className="text-[9.5px] font-bold" style={{ color: active ? 'var(--brand-primary)' : 'var(--text-tertiary)' }}>
            {count}
          </span>
        )}
      </button>
    )
  }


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
    const targetScopeKey = aiScopeKey
    setAiBusy(true)
    setAiState((prev) => ({
      scopeKey: targetScopeKey,
      result: prev.scopeKey === targetScopeKey ? prev.result : null,
      error: null,
    }))
    try {
      // 大模型调用最长 60 秒，后端已改成后台任务：这里提交 job_id 后每 1.5 秒轮询一次结果
      const { job_id } = await generateCqaAiAnalysisServer(productId, {
        cqa_name: chipName,
        standard_id: chipsData.standard_id,
        item_id: itemId || null,
        batch_from: applied.bf || undefined,
        batch_to: applied.bt || undefined,
        date_from: applied.df || undefined,
        date_to: applied.dt || undefined,
      })
      const deadline = Date.now() + 90_000
      while (Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 1500))
        const state = await fetchCqaAiAnalysisJobServer(productId, job_id)
        if (state.status === 'done' && state.result) {
          setAiState({
            scopeKey: targetScopeKey,
            result: {
              ...state.result,
              reason: state.result.reason ?? null,
              paragraphs: state.result.paragraphs ?? [],
            },
            error: null,
          })
          return
        }
        if (state.status === 'failed') {
          throw new Error(state.error ?? 'AI 分析失败')
        }
      }
      throw new Error('AI 分析超时')
    } catch (err) {
      console.error(err)
      setAiState({
        scopeKey: targetScopeKey,
        result: null,
        error: 'AI 分析生成失败，已显示规则分析结果',
      })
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
    setError(null)
    try {
      let chips = chipsData
      if (next.standard && next.standard !== standard) {
        // 页签上是标准缩写（ChP/USP/EP），接口要 UUID；不传的话后端会按默认标准返回，
        // 表现就是「页签切了、考察项还是原来那套」。
        const targetStandard = chipsData.standards.find((entry) => entry.code === next.standard)
        chips = await fetchCqaChipsServer(productId, targetStandard?.id ?? null)
        setChipsData(chips)
        // 后端找不到该标准时会回退默认标准，以返回的 code 为准
        setStandard(chips.standard_code || next.standard)
      }

      if (chips.chips.length === 0) {
        // 该标准下没有勾选任何考察项：清空选中态，界面走空态分支，不发起分析请求
        setChipName('')
        setItemId('')
        return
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
      setError(err)
    } finally {
      setLoading(false)
    }
  }

  function changeStandard(nextStandard: string) {
    setStandard(nextStandard)
    // 换标准后原 itemId 不再适用，清空让后端重新选默认子项
    void load({ standard: nextStandard, itemId: '' })
  }


  function changeItem(id: string) {
    void load({ itemId: id })
  }

  const appliedSummary = useMemo(() => {
    const parts: string[] = []
    if (applied.bf || applied.bt) parts.push(`批号 ${applied.bf || '…'} ～ ${applied.bt || '…'}`)
    if (applied.df || applied.dt) parts.push(`生产日期 ${applied.df || '…'} ～ ${applied.dt || '…'}`)
    return parts.join(' · ')
  }, [applied])

  function confirmFilters() {
    setApplied(filters)
    void load({ filters })
  }

  function clearFilters() {
    const empty = { bf: '', bt: '', df: '', dt: '' }
    setFilters(empty)
    setApplied(empty)
    void load({ filters: empty })
  }

  return (
    // 桌面端：整页绑定视口高度，各区块按比例分配，结果表在卡片内部滚动，页面本身不滚
    <div className="space-y-2 md:flex md:h-[calc(100dvh-112px)] md:min-h-[680px] md:flex-col md:gap-2 md:space-y-0 md:overflow-y-auto">
      <header className="flex flex-wrap items-end justify-between gap-2 md:shrink-0">
        <div>
          <nav className="mb-1 flex items-center gap-1.5 text-[11px] text-[var(--text-tertiary)]">
            <Link href="/quality/cpv" className="font-semibold text-[var(--brand-primary)] hover:opacity-75">
              持续工艺确认
            </Link>
            <span>›</span>
            <Link href={`/quality/cpv/${productId}`} className="font-semibold text-[var(--brand-primary)] hover:opacity-75">
              {productName}
            </Link>
            <span>›</span>
            <b className="text-[var(--text-secondary)]">CQA 参数</b>
          </nav>
          <h1 className="flex items-center gap-2 text-[18px] font-extrabold tracking-tight text-[var(--text-primary)]">
            <span className="h-[18px] w-1 rounded-sm bg-gradient-to-b from-[var(--brand-primary)] to-[var(--brand-hover)]" />
            {productName} · CQA 参数
          </h1>
        </div>
        <div className="flex items-center gap-2.5">
          <div className="inline-flex gap-0.5 rounded-[11px] border border-[var(--border-default)] bg-white p-[3px] shadow-sm">
            {standards.map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => changeStandard(code)}
                className={`h-[31px] cursor-pointer rounded-lg px-4 text-[12.5px] font-bold tracking-[0.03em] ${
                  code === standard ? '!text-white' : 'text-[var(--text-secondary)] hover:text-[var(--brand-primary)]'
                }`}
                style={
                  code === standard
                    ? { background: 'linear-gradient(135deg,var(--brand-primary),var(--brand-hover))', color: 'var(--brand-on-primary)' }
                    : undefined
                }
              >
                {code}
              </button>
            ))}
            {qcProductId && (
              <button
                type="button"
                onClick={() => setAttachOpen(true)}
                title="从质量检验台账选择标准，并勾选该标准下纳入 CQA 的考察项目"
                className="h-[31px] cursor-pointer rounded-lg border border-dashed border-[var(--brand-border-tint)] px-3 text-[12px] font-bold text-[var(--brand-primary)] hover:bg-[var(--bg-surface)]"
              >
                ＋ 添加标准
              </button>
            )}
          </div>
          <a
            href={noCqa ? undefined : exportHref}
            aria-disabled={noCqa}
            className={`inline-flex h-9 items-center rounded-[10px] border border-[var(--border-default)] bg-white px-4 text-[13px] font-semibold text-[var(--text-secondary)] transition-colors ${
              noCqa ? 'pointer-events-none opacity-45' : 'hover:border-[var(--brand-border-tint)] hover:text-[var(--brand-primary)]'
            }`}
            title={noCqa ? '该标准下没有考察项，无可导出数据' : '导出当前筛选范围内的 CQA 明细（批号、生产日期、各检验项目）'}
          >
            导出 Excel
          </a>
          <button
            type="button"
            disabled={noCqa}
            onClick={() => exportCqaReport(analysis, productName, filterText, aiResult?.paragraphs)}
            className={`h-9 rounded-[10px] px-4 text-[13px] font-semibold !text-white ${
              noCqa ? 'cursor-not-allowed opacity-45' : 'cursor-pointer'
            }`}
            style={{ background: 'linear-gradient(135deg,var(--brand-hover),var(--brand-primary))', color: 'var(--brand-on-primary)' }}
          >
            导出分析报告
          </button>
        </div>
      </header>

      <section className="rounded-[14px] border border-[var(--border-default)] bg-white px-4 py-2.5 shadow-sm md:shrink-0">
        {/* 考察项按 定量/定性 分段切换：默认停在定量，只渲染当前组的胶囊 */}
        <div className="grid grid-cols-[auto_1fr] items-center gap-x-2.5 gap-y-2">
          <span className="text-[10.5px] font-bold tracking-[0.1em] text-[var(--text-tertiary)]">CQA</span>
          <div className="justify-self-start">
            <div className="inline-flex rounded-[9px] border border-[var(--border-default)] bg-[var(--bg-surface)] p-0.5">
              {CHIP_GROUPS.map(([key, label, list]) => (
                <button
                  key={key}
                  type="button"
                  disabled={list.length === 0}
                  onClick={() => switchChipGroup(key)}
                  className={`h-[26px] cursor-pointer rounded-[7px] px-3 text-[12px] font-bold transition-all disabled:cursor-not-allowed disabled:opacity-40 ${
                    chipGroup === key
                      ? 'bg-white text-[var(--brand-primary)] shadow-[var(--shadow-panel)]'
                      : 'text-[var(--text-tertiary)] hover:text-[var(--brand-primary)]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <span />
          <div className="flex flex-wrap items-center gap-2">{visibleChips.map(renderChip)}</div>

          {/* 子项页签也放在第二列，左缘与分段控件、主胶囊齐平 */}
          {showChildTabs && activeChip && (
            <>
              <span />
              <div className="flex flex-wrap items-center gap-1.5">
                {groupChipItems(activeChip.items).map((group) => {
                  const selected = group.items.some((item) => item.id === itemId)
                  return (
                    <button
                      key={group.items[0].id}
                      type="button"
                      onClick={() => changeItem(group.items[0].id)}
                      className="h-[26px] max-w-[220px] cursor-pointer truncate rounded-[7px] border border-dashed bg-white px-2.5 text-[12px] font-semibold transition-all"
                      style={{
                        color: selected ? 'var(--brand-primary)' : 'var(--text-tertiary)',
                        borderColor: selected ? 'var(--brand-primary)' : 'var(--border-default)',
                      }}
                      title={group.label}
                    >
                      {group.label}
                    </button>
                  )
                })}
              </div>
            </>
          )}
        </div>

        <div className="mt-2 flex flex-nowrap items-center gap-3 overflow-x-auto border-t border-dashed border-[var(--brand-tint-hover)] pb-1 pt-2">
          <Field label="批号范围">
            <input
              value={filters.bf}
              onChange={(event) => setFilters({ ...filters, bf: event.target.value })}
              onKeyDown={(event) => {
                if (event.key === 'Enter') confirmFilters()
              }}
              placeholder="起始批号"
              className="h-[32px] w-[108px] rounded-lg border border-[var(--border-default)] px-2.5 text-[12px] outline-none focus:border-[var(--brand-primary)]"
            />
            <span className="flex-none text-[var(--text-tertiary)]">—</span>
            <input
              value={filters.bt}
              onChange={(event) => setFilters({ ...filters, bt: event.target.value })}
              onKeyDown={(event) => {
                if (event.key === 'Enter') confirmFilters()
              }}
              placeholder="结束批号"
              className="h-[32px] w-[108px] rounded-lg border border-[var(--border-default)] px-2.5 text-[12px] outline-none focus:border-[var(--brand-primary)]"
            />
          </Field>
          <Field label="生产日期范围">
            <input
              type="date"
              value={filters.df}
              onChange={(event) => setFilters({ ...filters, df: event.target.value })}
              className="h-[32px] w-[124px] rounded-lg border border-[var(--border-default)] px-2 text-[12px] outline-none focus:border-[var(--brand-primary)]"
            />
            <span className="flex-none text-[var(--text-tertiary)]">—</span>
            <input
              type="date"
              value={filters.dt}
              onChange={(event) => setFilters({ ...filters, dt: event.target.value })}
              className="h-[32px] w-[124px] rounded-lg border border-[var(--border-default)] px-2 text-[12px] outline-none focus:border-[var(--brand-primary)]"
            />
          </Field>
          <button
            type="button"
            onClick={confirmFilters}
            className="h-[32px] flex-none cursor-pointer rounded-[10px] px-3.5 text-[12px] font-bold !text-white shadow-[var(--shadow-hover)]"
            style={{ background: 'linear-gradient(135deg,var(--brand-hover),var(--brand-primary))', color: 'var(--brand-on-primary)' }}
          >
            确认筛选
          </button>
          <button
            type="button"
            onClick={clearFilters}
            className="h-[32px] flex-none cursor-pointer rounded-[10px] border border-[var(--border-default)] bg-white px-3 text-[12px] font-semibold text-[var(--text-secondary)] hover:border-[var(--brand-border-tint)] hover:text-[var(--brand-primary)]"
          >
            清除筛选
          </button>
          <span className="ml-auto shrink-0 whitespace-nowrap text-xs font-semibold text-[var(--text-tertiary)]">
            共 {analysis.batch_count} 批参与分析
          </span>
        </div>
        {appliedSummary && (
          <div className="mt-1.5 flex items-center gap-1.5 text-[11.5px] text-[var(--text-secondary)]">
            <span className="rounded bg-[var(--brand-tint)] px-1.5 py-0.5 text-[10.5px] font-bold text-[var(--brand-primary)]">已筛选</span>
            {appliedSummary}
          </div>
        )}
      </section>

      {analysis.missing_date_count > 0 && (
        <div className="rounded-lg border border-[var(--sem-warning-bd)] bg-[var(--sem-warning-bg)] px-3.5 py-2 text-[12px] text-[var(--warn-600)]">
          部分历史批次未维护生产日期（{analysis.missing_date_count} 批），已按批号排序参与分析。
        </div>
      )}

      {error ? <ErrorAlert error={error} className="mb-3" /> : null}

      {loading && <div className="rounded-lg bg-[var(--brand-tint-hover)] px-3.5 py-2 text-xs text-[var(--text-secondary)]">分析中…</div>}

      {noCqa && (
        <section className="rounded-[14px] border border-dashed border-[var(--brand-border-tint)] bg-[var(--bg-surface)] px-4 py-10 text-center">
          <p className="text-[13px] font-bold text-[var(--text-primary)]">该标准下还没有纳入 CQA 的检验项目</p>
          <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--text-tertiary)]">
            点右上角「＋ 添加标准」勾选该标准下的考察项，或切换到其他标准查看。
          </p>
        </section>
      )}

      {!noCqa && isQuant ? (
        <section className="grid grid-cols-2 gap-2 md:shrink-0 min-[1200px]:grid-cols-[repeat(6,1fr)_1.6fr]">
          <Kpi label="样本数量" value={stats?.sample_count ?? 0} unit="批" />
          <Kpi label="最小值" value={fmt(stats?.minimum)} unit={analysis.item.unit ?? ''} />
          <Kpi label="最大值" value={fmt(stats?.maximum)} unit={analysis.item.unit ?? ''} />
          <Kpi label="中位数" value={fmt(stats?.median)} unit={analysis.item.unit ?? ''} />
          <Kpi label="平均值" value={fmt(stats?.mean)} unit={analysis.item.unit ?? ''} />
          <Kpi label="标准差" value={fmt(stats?.std_dev)} unit={analysis.item.unit ?? ''} />
          <div
            className="col-span-2 flex h-[40px] items-center gap-3 rounded-[10px] border border-[var(--brand-tint)] bg-gradient-to-br from-[var(--brand-tint-hover)] to-[var(--brand-tint)] px-3 min-[1200px]:col-span-1"
            title={stats?.grade_reason ?? undefined}
          >
            <span className="flex items-baseline gap-1">
              <span className="text-[11px] font-bold tracking-[0.06em] text-[var(--text-tertiary)]">Cp</span>
              <span className="text-[18px] font-extrabold leading-none text-[var(--brand-primary)]">
                {stats?.cp === null || stats?.cp === undefined ? '—' : fmt(stats.cp)}
              </span>
            </span>
            <span className="flex items-baseline gap-1">
              <span className="text-[11px] font-bold tracking-[0.06em] text-[var(--text-tertiary)]">Cpk</span>
              <span className="text-[18px] font-extrabold leading-none text-[var(--brand-primary)]">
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

      {!noCqa && (
      <section
        className={`rounded-[14px] border border-[var(--border-default)] bg-white shadow-sm ${
          isQuant
            ? 'md:shrink-0'
            : 'md:flex md:min-h-0 md:flex-1 md:flex-col md:overflow-hidden'
        }`}
      >
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-default)] px-4 py-2 md:shrink-0">
          <h2 className="flex items-center gap-1.5 text-[13px] font-extrabold text-[var(--text-primary)]">
            <span className="h-3 w-1 rounded-sm bg-gradient-to-b from-[var(--brand-primary)] to-[var(--brand-hover)]" />
            {isQuant ? `${analysis.item.name} 趋势图${analysis.item.unit ? `（${analysis.item.unit}）` : ''}` : '定性项批次汇总'}
          </h2>
          {isQuant && (
            <div className="flex flex-wrap items-center gap-3 text-[10.5px] text-[var(--text-secondary)]">
              <Legend color="var(--red)" label="法定限 USL / LSL" />
              <Legend color="var(--warn-600)" label="内控限" />
              <Legend color="var(--text-tertiary)" label="均值" solid />
              <Legend color="var(--brand-primary)" label="批次值" solid />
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
      )}

      {/* 定性项没有趋势与能力分析，不占 AI 卡的位置，把空间完整让给结果表 */}
      {!noCqa && isQuant && (
      <section className="rounded-[14px] border border-[var(--brand-tint)] bg-gradient-to-br from-[var(--bg-surface)] to-[var(--brand-tint)] px-4 py-3 shadow-sm md:shrink-0">
        <div className="mb-1.5 flex shrink-0 items-center gap-2">
          <span
            className="flex h-[26px] w-[26px] items-center justify-center rounded-[8px] text-[12px] text-white"
            style={{ background: 'linear-gradient(135deg,var(--brand-hover),var(--brand-hover))' }}
          >
            ✦
          </span>
          <h2 className="text-[14px] font-extrabold text-[var(--text-primary)]">AI 趋势分析</h2>
          <span className="rounded-full border border-[var(--brand-border-tint)] bg-white px-2.5 py-0.5 text-[10px] font-bold tracking-[0.06em] text-[var(--text-tertiary)]">
            {aiResult?.source === 'llm' ? '大模型生成 · 需人工复核' : '规则分析 · 需人工复核'}
          </span>
          <button
            type="button"
            onClick={() => void handleGenerateAi()}
            disabled={aiBusy || noCqa}
            className="ml-auto cursor-pointer rounded-[10px] px-3.5 py-1.5 text-[12.5px] font-semibold !text-white disabled:cursor-wait disabled:opacity-70"
            style={{ background: 'linear-gradient(135deg,var(--brand-hover),var(--brand-primary))', color: 'var(--brand-on-primary)' }}
          >
            {aiBusy ? '大模型分析中…' : aiResult?.source === 'llm' ? '重新分析' : 'AI 深度分析'}
          </button>
        </div>
        {(aiResult?.degraded || aiError) && (
          <p className="mb-1.5 rounded-[8px] border border-[var(--sem-warning-bd)] bg-[var(--sem-warning-bg)] px-2.5 py-1 text-[11px] text-[var(--warn-600)]">
            {aiResult?.reason ?? aiError}
          </p>
        )}
        {/* 整块白底面板，段落之间只留间距，不再每段单独成卡 */}
        {/* 保留四段结构便于分块阅读，但行距与段距收紧；不设高度上限，避免末尾被截断 */}
        <div id="cqa-ai-body">
          <div className="space-y-1 rounded-[10px] border border-[var(--brand-tint)] bg-white/80 px-3.5 py-2.5 text-[13px] leading-[1.6] text-[var(--text-primary)]">
            {paragraphs.filter(Boolean).map((text, index) => (
              <p key={index}>{text}</p>
            ))}
          </div>
        </div>
        <div className="mt-2 flex shrink-0 items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={() => void load({})}
            className="ml-auto cursor-pointer rounded-[10px] border border-[var(--border-default)] bg-white px-3.5 py-1.5 text-[13px] font-semibold text-[var(--text-secondary)] hover:border-[var(--brand-border-tint)] hover:text-[var(--brand-primary)]"
          >
            重新生成
          </button>
        </div>
      </section>
      )}

      {qcProductId && (
        <CpvAttachStandardDialog
          isOpen={attachOpen}
          productId={productId}
          qcProductId={qcProductId}
          attachedCodes={standards}
          onClose={() => setAttachOpen(false)}
          onDone={() => router.refresh()}
        />
      )}
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  // 横向排布：标签在左、输入在右，整条筛选压成一行
  return (
    <div className="flex flex-none items-center gap-2">
      <label className="whitespace-nowrap text-[10.5px] font-bold tracking-[0.1em] text-[var(--text-tertiary)]">{label}</label>
      <div className="flex items-center gap-2">{children}</div>
    </div>
  )
}

function Kpi({ label, value, unit }: { label: string; value: string | number; unit?: string }) {
  return (
    <div className="cpv-rise flex h-[40px] items-end justify-between gap-2 rounded-[10px] border border-[var(--border-default)] bg-white px-3 pb-[6px] pt-0 shadow-sm">
      <span className="whitespace-nowrap pb-[1px] text-[12px] font-bold tracking-[0.06em] text-[var(--text-tertiary)]">{label}</span>
      <span className="cpv-num whitespace-nowrap text-[20px] font-extrabold leading-none tracking-tight text-[var(--text-primary)]">
        {value}
        {unit && <small className="ml-0.5 text-[11px] font-semibold text-[var(--text-tertiary)]">{unit}</small>}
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
