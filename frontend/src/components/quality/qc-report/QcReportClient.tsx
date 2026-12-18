'use client'

import { ErrorAlert } from '@/components/common/ErrorAlert'
import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { fetchQcBatchesClient, fetchQcItems, fetchQcStatsClient, qcExportUrl } from '@/lib/api/client/qc-report'
import { QcReportTable } from './QcReportTable'
import { QcBatchEntryModal } from './QcBatchEntryModal'
import type { QcBatchPageData, QcItem, QcLevel, QcStats } from '@/types/qc-report'

interface Props {
  productId: string
  productName: string
  abbr: string
  qualityStandard: string | null
  initialItems: QcItem[]
  initialBatches: QcBatchPageData
  initialStats: QcStats
  /** 该品种下的质量标准；多于一个时顶部出现切换页签 */
  standards: { id: string; code: string; name: string }[]
}

const PAGE_SIZE = 20

interface KpiDef {
  key: keyof QcStats | 'total'
  label: string
  /** 悬浮说明，补足被精简掉的括号内容 */
  hint: string
  level: QcLevel | ''
  /** 卡片配色变体：total / green / yellow / orange / red */
  tone: 'total' | 'green' | 'yellow' | 'orange' | 'red'
  icon: string
}

const KPI_DEFS: KpiDef[] = [
  { key: 'total', label: '在库批次', hint: '全部在库批次', level: '', tone: 'total', icon: '▦' },
  { key: 'normal', label: '正常', hint: '三层限值内', level: 'normal', tone: 'green', icon: '✓' },
  { key: 'trend', label: '超趋势', hint: '超趋势（3σ）', level: 'trend', tone: 'yellow', icon: '∿' },
  { key: 'internal', label: '超内控', hint: '超企业内控标准', level: 'internal', tone: 'orange', icon: '⚠' },
  { key: 'oos', label: '超法定', hint: '超法定标准（OOS）', level: 'oos', tone: 'red', icon: '✕' },
]

const TONE_STYLE: Record<KpiDef['tone'], { background: string; color: string; bar: string }> = {
  total: {
    background: 'linear-gradient(135deg,var(--brand-tint),var(--brand-tint-hover))',
    color: 'var(--brand-primary)',
    bar: 'linear-gradient(90deg,var(--brand-primary),var(--brand-hover))',
  },
  green: {
    background: 'linear-gradient(135deg,var(--sem-success-bg),var(--ok-50))',
    color: 'var(--ok-600)',
    bar: 'linear-gradient(90deg,var(--ok-600),var(--ok-600))',
  },
  yellow: {
    background: 'linear-gradient(135deg,var(--sem-warning-bg),var(--sem-warning-bd))',
    color: 'var(--warn-600)',
    bar: 'linear-gradient(90deg,var(--warn-600),var(--warn-600))',
  },
  orange: {
    background: 'linear-gradient(135deg,var(--sem-warning-bg),var(--sem-warning-bd))',
    color: 'var(--warn-600)',
    bar: 'linear-gradient(90deg,var(--warn-600),var(--warn-600))',
  },
  red: {
    background: 'linear-gradient(135deg,var(--red-bg),var(--red-border))',
    color: 'var(--red)',
    bar: 'linear-gradient(90deg,var(--red),var(--red))',
  },
}

/** 数字滚动：550ms 缓出，值变化时重新滚。 */
function CountUp({ value }: { value: number }) {
  const [display, setDisplay] = useState(value)
  const frame = useRef<number | null>(null)

  useEffect(() => {
    const duration = 550
    const startedAt = performance.now()
    const from = 0
    const step = (now: number) => {
      const progress = Math.min((now - startedAt) / duration, 1)
      const eased = 1 - Math.pow(1 - progress, 3)
      setDisplay(Math.round(from + (value - from) * eased))
      if (progress < 1) frame.current = requestAnimationFrame(step)
    }
    frame.current = requestAnimationFrame(step)
    return () => {
      if (frame.current) cancelAnimationFrame(frame.current)
    }
  }, [value])

  return <>{display}</>
}

export function QcReportClient({
  productId,
  productName,
  abbr,
  qualityStandard,
  initialItems,
  initialBatches,
  initialStats,
  standards,
}: Props) {
  // 检验项目与限值随标准变化：批次按标准隔离，限值也取该标准的
  // 项目是品种级存储，标准靠 is_applicable 决定归属：
  // 这里统一过滤，保证表格、KPI、导出用的是同一份清单，不出现别的标准的项目
  const [allItems, setAllItems] = useState(initialItems)
  const items = useMemo(() => allItems.filter((item) => item.is_applicable !== false), [allItems])
  const [batchPage, setBatchPage] = useState(initialBatches)
  const [stats, setStats] = useState(initialStats)
  const [page, setPage] = useState(1)
  const [keyword, setKeyword] = useState('')
  const [level, setLevel] = useState<QcLevel | ''>('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [entryOpen, setEntryOpen] = useState(false)
  // 当前查看的标准：切换后按该标准重判本页批次（不落库）
  const [standardId, setStandardId] = useState(standards[0]?.id ?? '')
  const activeStandard = standards.find((entry) => entry.id === standardId) ?? standards[0]

  /** 翻页 / 筛选 / 新增后统一走这里刷新，不在 effect 里发请求。 */
  async function load(
    nextPage: number,
    nextKeyword: string,
    nextLevel: QcLevel | '',
    nextStandardId: string = standardId,
  ) {
    setLoading(true)
    setError(null)
    try {
      const [batchData, statsData, itemData] = await Promise.all([
        fetchQcBatchesClient({
          productId,
          page: nextPage,
          page_size: PAGE_SIZE,
          batch_no: nextKeyword || undefined,
          level: nextLevel || undefined,
          standard_id: nextStandardId || undefined,
        }),
        fetchQcStatsClient(productId, nextStandardId || undefined),
        fetchQcItems(productId, nextStandardId || undefined),
      ])
      setBatchPage(batchData)
      setStats(statsData)
      setAllItems(itemData)
      setPage(nextPage)
    } catch (err: unknown) {
      setError(err)
    } finally {
      setLoading(false)
    }
  }

  function applyLevel(next: QcLevel | '') {
    setLevel(next)
    void load(1, keyword, next)
  }

  function switchStandard(nextId: string) {
    if (nextId === standardId) return
    // 先清空再拉取：否则新页签会短暂渲染上一标准的列（列数、项目名都不对）
    setAllItems([])
    setBatchPage((prev) => ({ ...prev, items: [], total: 0 }))
    setStandardId(nextId)
    void load(1, keyword, level, nextId)
  }

  const totalPages = Math.max(1, Math.ceil(batchPage.total / PAGE_SIZE))
  // 品种到底有没有数据，要看全量统计，不能看筛选后的条数
  const hasAnyBatch = stats.total > 0
  const isFiltering = Boolean(keyword || level)

  return (
    <div className="p-6">
      <header className="qc-enter mb-[18px] flex flex-wrap items-end justify-between gap-4">
        <div>
          <nav className="qc-crumb">
            <Link href="/quality/inspection">品种台账</Link>
            <span>/</span>
            <Link href={`/quality/inspection/${productId}`} aria-current="page">
              检验数据报表
            </Link>
          </nav>
          <h1 className="qc-page-title">检验数据报表</h1>
          <p className="qc-sub">
            <b style={{ color: 'var(--ink)', fontWeight: 700 }}>
              {productName}
              {abbr ? `（${abbr}）` : ''}
            </b>
            {' · '}
            {activeStandard?.code || qualityStandard || '未填写质量标准'} ·{' '}
            <span className="qc-num">{items.length}</span> 个检验项目 ·{' '}
            <span className="qc-num">{batchPage.total}</span> 批
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {standards.length > 1 && (
            <div
              className="inline-flex gap-0.5 rounded-[11px] border border-[var(--border-default)] bg-white p-[3px] shadow-sm"
              title="切换标准后，表格按该标准的限值重新判定"
            >
              {standards.map((entry) => {
                const active = entry.id === standardId
                return (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => switchStandard(entry.id)}
                    className={`h-[31px] cursor-pointer rounded-lg px-3.5 text-[12.5px] font-bold ${
                      active ? '!text-white' : 'text-[var(--text-secondary)] hover:text-[var(--brand-primary)]'
                    }`}
                    style={
                      active
                        ? { background: 'linear-gradient(135deg,var(--brand-primary),var(--brand-hover))', color: 'var(--brand-on-primary)' }
                        : undefined
                    }
                    title={entry.name}
                  >
                    {entry.code}
                  </button>
                )
              })}
            </div>
          )}
          <a
            href={qcExportUrl(productId, {
              batch_no: keyword || undefined,
              level: level || undefined,
              standard_id: standardId || undefined,
            })}
            className="qc-btn qc-btn-primary"
          >
            <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.6">
              <path
                d="M8 2.5v7M5 6.5 8 9.5l3-3M2.5 11.5v1a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1v-1"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            导出当前结果
          </a>
          <button type="button" onClick={() => setEntryOpen(true)} className="qc-btn">
            <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M8 3v10M3 8h10" strokeLinecap="round" />
            </svg>
            新增检验批次
          </button>
        </div>
      </header>

      <div
        className="qc-enter mb-4 grid grid-cols-2 gap-2.5 min-[720px]:grid-cols-5"
        style={{ animationDelay: '.05s' }}
      >
        {KPI_DEFS.map((kpi) => {
          const active = level === kpi.level
          const value = kpi.key === 'total' ? stats.total : (stats[kpi.key as keyof QcStats] as number)
          const tone = TONE_STYLE[kpi.tone]
          // 0 分两种：真没数据，和「有数据但这层没有超标」
          const hint =
            (value ?? 0) > 0
              ? kpi.hint
              : stats.total === 0
                ? '尚无批次数据'
                : `当前 ${stats.total} 批中无此等级`
          return (
            <button
              key={kpi.key}
              type="button"
              onClick={() => applyLevel(kpi.level)}
              title={hint}
              className={`qc-mini text-left ${active ? 'on' : ''}`}
              style={{ background: tone.background }}
            >
              <span className="absolute inset-x-0 top-0 h-[3px]" style={{ background: tone.bar }} aria-hidden />
              <span className="mico" aria-hidden>
                <span style={{ color: tone.color, fontSize: 13 }}>{kpi.icon}</span>
              </span>
              <span className="min-w-0">
                <span className="n block" style={{ color: tone.color }}>
                  <CountUp value={value ?? 0} />
                </span>
                <span className="l block truncate">{kpi.label}</span>
              </span>
            </button>
          )
        })}
      </div>

      <div className="qc-filterbar qc-enter mb-4" style={{ animationDelay: '.1s' }}>
        <div className="qc-field">
          <label htmlFor="qc-batch-search">批号</label>
          <input
            id="qc-batch-search"
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void load(1, keyword, level)
            }}
            placeholder="模糊搜索，回车确认"
            className="w-[220px]"
          />
        </div>
        <div className="qc-field">
          <label htmlFor="qc-level-filter">判定等级</label>
          <select
            id="qc-level-filter"
            value={level}
            onChange={(event) => {
              const next = event.target.value as QcLevel | ''
              setLevel(next)
              void load(1, keyword, next)
            }}
          >
            <option value="">全部</option>
            <option value="oos">超法定</option>
            <option value="internal">超内控</option>
            <option value="trend">超趋势</option>
            <option value="normal">正常</option>
            <option value="pending">待检</option>
          </select>
        </div>
        {(keyword || level) && (
          <button
            type="button"
            onClick={() => {
              setKeyword('')
              setLevel('')
              void load(1, '', '')
            }}
            className="qc-btn qc-btn-sm"
          >
            重置
          </button>
        )}
        <span className="qc-num ml-auto self-end pb-2 text-[12px] font-semibold text-[var(--ink-3)]">
          {loading ? '加载中…' : `共 ${batchPage.total} 条 · ${items.length} 个项目列`}
        </span>
      </div>

      {error ? <ErrorAlert error={error} className="mb-3" /> : null}

      <section
        className="qc-panel qc-enter overflow-hidden"
        style={{ animationDelay: '.15s' }}
      >
        {batchPage.items.length === 0 ? (
          <div
            className="flex flex-col items-center justify-center px-6 py-16 text-center"
            style={{ minHeight: 'min(520px, calc(100vh - 300px))' }}
          >
            {hasAnyBatch ? (
              <>
                <p className="text-[13px] text-[var(--ink-2)]">当前筛选下没有符合条件的批次</p>
                <p className="mt-1 text-[12px] text-[var(--ink-3)]">
                  本品种共 <span className="qc-num">{stats.total}</span> 批数据，只是没有满足当前条件的记录
                </p>
                {isFiltering && (
                  <button
                    type="button"
                    onClick={() => {
                      setKeyword('')
                      setLevel('')
                      void load(1, '', '')
                    }}
                    className="qc-btn qc-btn-sm mt-3"
                  >
                    清除筛选
                  </button>
                )}
              </>
            ) : (
              <>
                <p className="text-[13px] text-[var(--ink-2)]">还没有检验数据</p>
                <p className="mt-1 text-[12px] text-[var(--ink-3)]">
                  点「新增检验批次」录入，或在新建品种时上传结果表
                </p>
              </>
            )}
          </div>
        ) : (
          <QcReportTable items={items} batches={batchPage.items} />
        )}
      </section>

      {batchPage.total > PAGE_SIZE && (
        <div className="mt-3 flex items-center justify-between">
          <span className="qc-num text-[12px] text-[var(--ink-3)]">
            第 {page} / {totalPages} 页
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => void load(Math.max(1, page - 1), keyword, level)}
              className="qc-btn qc-btn-sm disabled:cursor-not-allowed disabled:opacity-50"
            >
              上一页
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => void load(Math.min(totalPages, page + 1), keyword, level)}
              className="qc-btn qc-btn-sm disabled:cursor-not-allowed disabled:opacity-50"
            >
              下一页
            </button>
          </div>
        </div>
      )}

      <QcBatchEntryModal
        open={entryOpen}
        productId={productId}
        standardId={standardId}
        onClose={() => setEntryOpen(false)}
        onCreated={() => void load(page, keyword, level)}
      />
    </div>
  )
}
