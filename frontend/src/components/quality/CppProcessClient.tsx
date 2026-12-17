'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { updateCpvParameter } from '@/actions/quality-cpv'
import { CpvImportDrawer } from '@/components/quality/CpvImportDrawer'
import { dotRadius, lineWidth, visibleLabelIndexes } from '@/lib/cpv/trend-labels'
import { useTrendZoom } from '@/lib/cpv/use-trend-zoom'
import type { CpvBatchWide, CpvParameter } from '@/types/quality-cpv'

interface CppProcessClientProps {
  productId: string
  productName: string
  parameters: CpvParameter[]
  batches: CpvBatchWide[]
  totalBatches: number
  /** 详情页速览 ?param= 直达某个参数 */
  initialParamId?: string
  /** 详情页「上传 Excel」入口 ?upload=1 自动打开抽屉 */
  autoOpenUpload?: boolean
}

interface TrendPoint {
  batchNo: string
  value: number | null
  judge: string
}

const RED = 'var(--red)'
const ORANGE = 'var(--warn-600)'
const YELLOW = 'var(--warn-600)'
const MEAN = 'var(--text-tertiary)'
const BRAND = 'var(--brand-primary)'

function fmt(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—'
  // 工艺参数统一保留两位小数，避免 99.53846153846155 这类长尾
  return String(Math.round(value * 100) / 100)
}

export function CppProcessClient({
  productId,
  productName,
  parameters,
  batches,
  totalBatches,
  initialParamId,
  autoOpenUpload,
}: CppProcessClientProps) {
  const router = useRouter()
  const [expanded, setExpanded] = useState(false)
  const [activeKey, setActiveKey] = useState(
    initialParamId && parameters.some((parameter) => parameter.id === initialParamId)
      ? initialParamId
      : (parameters[0]?.id ?? ''),
  )
  const [uploadOpen, setUploadOpen] = useState(Boolean(autoOpenUpload))
  const [adjustOpen, setAdjustOpen] = useState(false)
  // 草稿态：输入框绑定它，打字不发请求
  const [filters, setFilters] = useState({ bf: '', bt: '', df: '', dt: '' })
  // 生效态：图表、导出与统计都以它为准
  const [applied, setApplied] = useState({ bf: '', bt: '', df: '', dt: '' })

  const active = parameters.find((parameter) => parameter.id === activeKey) ?? parameters[0]

  const appliedSummary = useMemo(() => {
    const parts: string[] = []
    if (applied.bf || applied.bt) parts.push(`批号 ${applied.bf || '…'} ～ ${applied.bt || '…'}`)
    if (applied.df || applied.dt) parts.push(`生产日期 ${applied.df || '…'} ～ ${applied.dt || '…'}`)
    return parts.join(' · ')
  }, [applied])

  const rows = useMemo(() => {
    return batches.filter((batch) => {
      if (applied.bf && batch.batch_no < applied.bf) return false
      if (applied.bt && batch.batch_no > applied.bt) return false
      if (applied.df && (batch.production_date ?? '') < applied.df) return false
      if (applied.dt && (batch.production_date ?? '') > applied.dt) return false
      return true
    })
  }, [batches, applied])

  const points: TrendPoint[] = useMemo(() => {
    if (!active) return []
    return rows
      .map((batch) => {
        const cell = batch.parameters[active.name]
        const raw = cell?.value
        const value = raw === null || raw === undefined || raw === '' ? null : Number(raw)
        const numeric = value !== null && Number.isFinite(value) ? value : null
        let judge = '正常'
        if (numeric !== null && active.upper_limit !== null && numeric > active.upper_limit) judge = '超控制限'
        else if (numeric !== null && active.lower_limit !== null && numeric < active.lower_limit) judge = '超控制限'
        else if (numeric !== null && active.control_upper !== null && numeric > active.control_upper) judge = '超内控'
        else if (numeric !== null && active.control_lower !== null && numeric < active.control_lower) judge = '超内控'
        return { batchNo: batch.batch_no, value: numeric, judge }
      })
      .filter((point) => point.value !== null)
  }, [rows, active])

  const lastBatch = rows.length ? rows[rows.length - 1].batch_no : '—'

  // 导出与页面筛选保持一致：带批号范围与生产日期范围
  const exportHref = useMemo(() => {
    const params = new URLSearchParams({ data_type: 'CPP' })
    if (applied.bf) params.set('batch_from', applied.bf)
    if (applied.bt) params.set('batch_to', applied.bt)
    if (applied.df) params.set('start_date', applied.df)
    if (applied.dt) params.set('end_date', applied.dt)
    return `/api/v1/quality/cpv/products/${productId}/export?${params.toString()}`
  }, [productId, applied])

  return (
    // 桌面端：整页绑定视口高度，宽表在卡片内滚动，页面本身不滚
    <div className="space-y-2 md:flex md:h-[calc(100dvh-112px)] md:min-h-[680px] md:flex-col md:gap-2 md:space-y-0 md:overflow-hidden">
      <header className="flex flex-wrap items-end justify-between gap-2 md:shrink-0">
        <div>
          <nav className="mb-1 flex items-center gap-1.5 text-[11px] text-[var(--text-tertiary)]">
            <Link href="/quality/cpv" className="font-semibold text-[var(--brand-primary)]">
              持续工艺确认
            </Link>
            <span>›</span>
            <Link href={`/quality/cpv/${productId}`} className="font-semibold text-[var(--brand-primary)]">
              {productName}
            </Link>
            <span>›</span>
            <b className="text-[var(--text-secondary)]">CPP 工艺参数</b>
          </nav>
          <h1 className="flex items-center gap-2 text-[18px] font-extrabold tracking-tight text-[var(--text-primary)]">
            <span className="h-[18px] w-1 rounded-sm bg-gradient-to-b from-[var(--brand-primary)] to-[var(--brand-hover)]" />
            CPP 工艺参数
          </h1>
          <p className="mt-0.5 text-[11px] text-[var(--text-tertiary)]">{productName} · 数据来自车间 Excel 导入</p>
        </div>
        <div className="flex items-center gap-2.5">
          <Link
            href={`/quality/cpv/${productId}/cpp/batches`}
            className="inline-flex h-9 items-center rounded-[10px] border border-[var(--border-default)] bg-white px-4 text-[13px] font-semibold text-[var(--text-secondary)] hover:border-[var(--brand-border-tint)] hover:text-[var(--brand-primary)]"
          >
            查看批次数据
          </Link>
          <a
            href={exportHref}
            className="inline-flex h-9 items-center rounded-[10px] border border-[var(--border-default)] bg-white px-4 text-[13px] font-semibold text-[var(--text-secondary)] hover:border-[var(--brand-border-tint)] hover:text-[var(--brand-primary)]"
          >
            导出 Excel
          </a>
          <button
            type="button"
            onClick={() => setUploadOpen(true)}
            className="h-9 cursor-pointer rounded-[10px] px-4 text-[13px] font-semibold !text-white"
            style={{ background: 'linear-gradient(135deg,var(--brand-hover),var(--brand-primary))', color: 'var(--brand-on-primary)' }}
          >
            上传 Excel
          </button>
        </div>
      </header>

      <section className="flex flex-wrap gap-6 rounded-[14px] border border-[var(--border-default)] bg-white px-4 py-2.5 shadow-sm md:shrink-0">
        <Summary value={parameters.length} unit="项" label={`监控参数（考核 ${parameters.filter((item) => item.is_enabled).length}）`} />
        <Summary value={totalBatches} unit="批" label="在库批次" />
        <Summary value={lastBatch} label="最近导入批次" />
        <div className="ml-auto self-center text-[11px] text-[var(--text-tertiary)]">上次导入：车间 Excel</div>
      </section>

      <section className="overflow-hidden rounded-[14px] border border-[var(--border-default)] bg-white shadow-sm md:shrink-0">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-default)] px-4 py-2">
          <h2 className="flex items-center gap-2 text-sm font-extrabold text-[var(--text-primary)]">
            <span className="h-3.5 w-1 rounded-sm bg-gradient-to-b from-[var(--brand-primary)] to-[var(--brand-hover)]" />
            监控参数
            <span className="text-[11px] font-normal text-[var(--text-tertiary)]">列表已收纳 · 展开可查看并联动趋势图</span>
          </h2>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setAdjustOpen(true)}
              className="h-8 cursor-pointer rounded-lg border border-[var(--border-default)] bg-white px-3 text-[12px] font-semibold text-[var(--text-secondary)] hover:border-[var(--brand-border-tint)] hover:text-[var(--brand-primary)]"
            >
              参数调整
            </button>
            <button
              type="button"
              onClick={() => setExpanded(!expanded)}
              className="h-8 cursor-pointer rounded-lg border border-[var(--border-default)] bg-white px-3 text-[12px] font-semibold text-[var(--text-secondary)] hover:border-[var(--brand-border-tint)] hover:text-[var(--brand-primary)]"
            >
              {expanded ? '收起列表' : '展开列表'}
            </button>
          </div>
        </header>

        {/* 考察项切换：直接点选参数，联动下方趋势图与宽表高亮 */}
        <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--border-subtle)] px-4 py-2">
          <span className="mr-0.5 text-[10.5px] font-bold tracking-[0.1em] text-[var(--text-tertiary)]">考察项</span>
          {parameters.map((parameter) => {
            const active = parameter.id === activeKey
            return (
              <button
                key={parameter.id}
                type="button"
                onClick={() => setActiveKey(parameter.id)}
                className={`h-[26px] cursor-pointer rounded-[7px] border bg-white px-2.5 text-[11.5px] font-semibold transition-all ${
                  parameter.is_enabled ? '' : 'border-dashed'
                }`}
                style={{
                  color: active ? 'var(--brand-primary)' : 'var(--text-tertiary)',
                  borderColor: active ? 'var(--brand-primary)' : parameter.is_enabled ? 'var(--border-default)' : 'var(--border-default)',
                }}
                title={parameter.name}
              >
                {parameter.name}
                {parameter.unit && <span className="ml-1 text-[10px] opacity-70">{parameter.unit}</span>}
              </button>
            )
          })}
        </div>

        {expanded && (
          <div className="overflow-x-auto">
            <table className="w-full table-fixed border-collapse text-[12.5px]">
              <thead>
                <tr className="bg-[var(--bg-surface)] text-[var(--text-secondary)]">
                  <th className="w-[220px] border-b border-[var(--border-default)] px-3 py-2.5 text-center font-bold">参数名</th>
                  <th className="w-[90px] border-b border-[var(--border-default)] px-3 py-2.5 text-center font-bold">单位</th>
                  <th className="border-b border-[var(--border-default)] px-3 py-2.5 text-center font-bold">控制上下限</th>
                  <th className="border-b border-[var(--border-default)] px-3 py-2.5 text-center font-bold">内控上下限</th>
                </tr>
              </thead>
              <tbody>
                {parameters.map((parameter) => (
                  <tr
                    key={parameter.id}
                    onClick={() => setActiveKey(parameter.id)}
                    className={`cursor-pointer hover:bg-[var(--bg-surface)] ${parameter.id === activeKey ? 'bg-[var(--brand-tint-hover)]' : ''} ${
                      parameter.is_enabled ? '' : 'opacity-45'
                    }`}
                  >
                    <td className="border-b border-[var(--border-subtle)] px-3 py-2.5 text-center font-semibold text-[var(--text-primary)]">
                      {parameter.name}
                      {!parameter.is_enabled && (
                        <span className="ml-1.5 rounded bg-[var(--border-subtle)] px-1.5 py-0.5 text-[10px] text-[var(--text-tertiary)]">不考核</span>
                      )}
                    </td>
                    <td className="border-b border-[var(--border-subtle)] px-3 py-2.5 text-center text-[var(--text-secondary)]">{parameter.unit ?? '—'}</td>
                    <td className="border-b border-[var(--border-subtle)] px-3 py-2.5 text-center text-[var(--text-primary)]">
                      {fmt(parameter.lower_limit)} ~ {fmt(parameter.upper_limit)}
                    </td>
                    <td className="border-b border-[var(--border-subtle)] px-3 py-2.5 text-center text-[var(--text-secondary)]">
                      {fmt(parameter.control_lower)} ~ {fmt(parameter.control_upper)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="border-t border-[var(--border-default)] px-[18px] py-2 text-[10.5px] text-[var(--text-tertiary)]">
          点击行联动趋势图 · 「不考核」参数不参与超限判定
        </div>
      </section>

      <section className="overflow-visible rounded-[14px] border border-[var(--border-default)] bg-white shadow-sm md:shrink-0">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-default)] px-4 py-2">
          <h2 className="flex items-center gap-2 text-sm font-extrabold text-[var(--text-primary)]">
            <span className="h-3.5 w-1 rounded-sm bg-gradient-to-b from-[var(--brand-primary)] to-[var(--brand-hover)]" />
            {active ? `${active.name} 趋势图${active.unit ? `（${active.unit}）` : ''}` : '趋势图'}
          </h2>
          <div className="flex flex-wrap items-center gap-3.5 text-[11px] text-[var(--text-secondary)]">
            <Legend color={RED} label="控制限" />
            <Legend color={YELLOW} label="内控限" />
            <Legend color={MEAN} label="均值" solid />
            <Legend color={BRAND} label="批次值" solid />
          </div>
        </header>

        <div className="flex flex-wrap items-end gap-3 border-b border-dashed border-[var(--brand-tint-hover)] px-[18px] py-2.5">
          <input
            value={filters.bf}
            onChange={(event) => setFilters({ ...filters, bf: event.target.value })}
            placeholder="起始批号"
            className="h-8 w-[126px] rounded-lg border border-[var(--border-default)] px-2 text-[12px] outline-none focus:border-[var(--brand-primary)]"
          />
          <span className="text-[var(--text-tertiary)]">—</span>
          <input
            value={filters.bt}
            onChange={(event) => setFilters({ ...filters, bt: event.target.value })}
            placeholder="结束批号"
            className="h-8 w-[126px] rounded-lg border border-[var(--border-default)] px-2 text-[12px] outline-none focus:border-[var(--brand-primary)]"
          />
          <input
            type="date"
            value={filters.df}
            onChange={(event) => setFilters({ ...filters, df: event.target.value })}
            className="h-8 rounded-lg border border-[var(--border-default)] px-2 text-[12px] outline-none focus:border-[var(--brand-primary)]"
          />
          <span className="text-[var(--text-tertiary)]">—</span>
          <input
            type="date"
            value={filters.dt}
            onChange={(event) => setFilters({ ...filters, dt: event.target.value })}
            className="h-8 rounded-lg border border-[var(--border-default)] px-2 text-[12px] outline-none focus:border-[var(--brand-primary)]"
          />
          <button
            type="button"
            onClick={() => setApplied(filters)}
            className="h-8 cursor-pointer rounded-lg px-3.5 text-[12px] font-bold !text-white shadow-[0_4px_14px_rgba(79,70,201,0.24)]"
            style={{ background: 'linear-gradient(135deg,var(--brand-hover),var(--brand-primary))', color: 'var(--brand-on-primary)' }}
          >
            确认筛选
          </button>
          <button
            type="button"
            onClick={() => {
              const empty = { bf: '', bt: '', df: '', dt: '' }
              setFilters(empty)
              setApplied(empty)
            }}
            className="h-8 cursor-pointer rounded-lg border border-[var(--border-default)] bg-white px-3 text-[12px] font-semibold text-[var(--text-secondary)]"
          >
            清除筛选
          </button>
          <span className="ml-auto text-[11px] text-[var(--text-tertiary)]">共 {points.length} 批</span>
        </div>
        {appliedSummary && (
          <div className="flex items-center gap-1.5 border-b border-dashed border-[var(--brand-tint-hover)] px-[18px] pb-2 text-[11.5px] text-[var(--text-secondary)]">
            <span className="rounded bg-[var(--brand-tint)] px-1.5 py-0.5 text-[10.5px] font-bold text-[var(--brand-primary)]">已筛选</span>
            {appliedSummary}
          </div>
        )}

        <TrendSvg points={points} parameter={active} />
      </section>

      {/* 批次明细已移到独立子页面 /cpp/batches，主页只保留趋势与参数 */}

      {adjustOpen && active && (
        <AdjustModal
          parameters={parameters}
          onClose={() => setAdjustOpen(false)}
          onSaved={() => {
            setAdjustOpen(false)
            router.refresh()
          }}
        />
      )}

      <CpvImportDrawer
        isOpen={uploadOpen}
        onClose={() => setUploadOpen(false)}
        productId={productId}
        productName={productName}
        dataType="CPP"
        onSuccess={() => router.refresh()}
      />
    </div>
  )
}

function Summary({ value, unit, label }: { value: number | string; unit?: string; label: string }) {
  return (
    <div>
      <div className="text-[18px] font-extrabold leading-tight text-[var(--text-primary)]">
        {value}
        {unit && <small className="ml-0.5 text-[11px] font-semibold text-[var(--text-tertiary)]">{unit}</small>}
      </div>
      <div className="mt-0.5 text-[10.5px] text-[var(--text-tertiary)]">{label}</div>
    </div>
  )
}

function Legend({ color, label, solid }: { color: string; label: string; solid?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <i className="inline-block w-4" style={{ borderTop: `2.5px ${solid ? 'solid' : 'dashed'} ${color}` }} />
      {label}
    </span>
  )
}

function TrendSvg({ points, parameter }: { points: TrendPoint[]; parameter?: CpvParameter }) {
  const [hover, setHover] = useState<number | null>(null)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const svgRef = useRef<SVGSVGElement | null>(null)
  const dragRef = useRef<{ active: boolean; lastX: number }>({ active: false, lastX: 0 })
  const [dragging, setDragging] = useState(false)
  const zoom = useTrendZoom(points.length)
  // 解构出 zoomAt 作为依赖项：它是 useCallback 稳定引用，避免每次缩放都重绑监听
  const { zoomAt } = zoom

  // 滚轮缩放：监听挂在整块图表容器上（含四周留白），依赖只用稳定的 zoomAt，
  // 避免每次缩放都解绑重绑导致事件落空；非 passive 才能阻止页面跟着滚。
  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const handler = (event: WheelEvent) => {
      event.preventDefault()
      const svg = svgRef.current
      const rect = (svg ?? container).getBoundingClientRect()
      const xInView = ((event.clientX - rect.left) / rect.width) * 920
      zoomAt(Math.min(1, Math.max(0, (xInView - 46) / (920 - 46 - 58))), event.deltaY < 0 ? 1.15 : 1 / 1.15)
    }
    container.addEventListener('wheel', handler, { passive: false })
    return () => container.removeEventListener('wheel', handler)
  }, [zoomAt])

  const handlePointerDown = (event: React.PointerEvent<SVGSVGElement>) => {
    if (!zoom.isZoomed) return
    // 阻止浏览器启动文本选择，并清掉可能残留的选区
    event.preventDefault()
    window.getSelection()?.removeAllRanges()
    dragRef.current = { active: true, lastX: event.clientX }
    setDragging(true)
    // 按下即清掉落点击中的气泡，拖动期间不再更新
    setHover(null)
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  const handlePointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    if (!dragRef.current.active) return
    const element = svgRef.current
    if (!element) return
    const rect = element.getBoundingClientRect()
    const deltaPx = ((event.clientX - dragRef.current.lastX) / rect.width) * 920
    dragRef.current.lastX = event.clientX
    zoom.panByRatio(-deltaPx / (920 - 46 - 58))
  }

  const handlePointerUp = (event: React.PointerEvent<SVGSVGElement>) => {
    if (!dragRef.current.active) return
    dragRef.current.active = false
    setDragging(false)
    // 松手位置不残留提示框，移动鼠标后重新出现
    setHover(null)
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  if (!parameter || points.length === 0) {
    return <div className="flex h-[150px] items-center justify-center text-[12px] text-[var(--text-tertiary)]">当前筛选范围内无该参数数据</div>
  }

  const CW = 920
  const CH = 200
  const PL = 46
  const PR = 58
  const PT = 10
  const PB = 70
  const PLOT_W = CW - PL - PR
  const PLOT_H = CH - PT - PB

  const values = points.map((point) => point.value as number)
  const limits = [parameter.lower_limit, parameter.upper_limit, parameter.control_lower, parameter.control_upper].filter(
    (value): value is number => value !== null && value !== undefined,
  )
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length
  const all = [...values, ...limits, mean]
  let low = Math.min(...all)
  let high = Math.max(...all)
  if (low === high) {
    low -= 1
    high += 1
  }
  const pad = (high - low) * 0.08
  low -= pad
  high += pad

  // 只对可见窗口做横向映射；纵轴始终按全量计算，缩放时不会纵向跳动
  const x = (index: number) => {
    const span = zoom.visible - 1
    if (span <= 0) return PL + PLOT_W / 2
    return PL + ((index - zoom.start) / span) * PLOT_W
  }
  const y = (value: number) => PT + (1 - (value - low) / (high - low)) * PLOT_H
  // 拖动期间不显示任何悬停反馈（十字线/高亮点/气泡）
  const hovered = !dragging && hover !== null && hover >= zoom.start && hover <= zoom.end ? points[hover] : null

  const labelSet = visibleLabelIndexes(zoom.start, zoom.end, PLOT_W)
  const radius = dotRadius(zoom.visible)
  const strokeWidth = lineWidth(zoom.visible)
  const lineFrom = Math.max(0, zoom.start - 1)
  const lineTo = Math.min(points.length - 1, zoom.end + 1)
  const pathD = (() => {
    const segments: string[] = []
    for (let index = lineFrom; index <= lineTo; index += 1) {
      const point = points[index]
      segments.push(`${index === lineFrom ? 'M' : 'L'}${x(index).toFixed(1)},${y(point.value as number).toFixed(1)}`)
    }
    return segments.join(' ')
  })()

  const line = (value: number | null, color: string, label: string, dashed: boolean) => {
    if (value === null || value === undefined) return null
    return (
      <g key={`${label}-${value}`}>
        <line x1={PL} y1={y(value)} x2={CW - PR} y2={y(value)} stroke={color} strokeWidth="1.5" strokeDasharray={dashed ? '7 5' : undefined} opacity="0.85" />
        <text x={CW - PR + 6} y={y(value) + 3.5} fontSize="8.5" fill={color} fontWeight="700">
          {label} {fmt(value)}
        </text>
      </g>
    )
  }

  return (
    <div
      ref={containerRef}
      className="relative select-none px-3 pb-1 pt-1"
      onDragStart={(event) => event.preventDefault()}
    >
      <svg
        ref={svgRef}
        viewBox={`0 0 ${CW} ${CH}`}
        className="block h-auto w-full"
        style={{
          aspectRatio: `${CW} / ${CH}`,
          overflow: 'visible',
          cursor: dragging ? 'grabbing' : zoom.isZoomed ? 'grab' : 'default',
          touchAction: 'none',
          // 拖动时不允许选中横轴批号等文字
          userSelect: 'none',
          WebkitUserSelect: 'none',
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerUp}
        onDoubleClick={() => {
          zoom.reset()
          setHover(null)
        }}
      >
        <defs>
          <clipPath id="cpp-trend-clip">
            <rect x={PL} y={PT} width={PLOT_W} height={PLOT_H} />
          </clipPath>
        </defs>

        {[0, 1, 2, 3, 4].map((grid) => {
          const value = low + ((high - low) * grid) / 4
          return (
            <g key={grid}>
              <line x1={PL} y1={y(value)} x2={CW - PR} y2={y(value)} stroke="var(--brand-tint-hover)" />
              <text x={PL - 8} y={y(value) + 3.5} textAnchor="end" fontSize="8.5" fill="var(--text-tertiary)">
                {fmt(value)}
              </text>
            </g>
          )
        })}
        {line(parameter.upper_limit, RED, 'UCL', true)}
        {line(parameter.lower_limit, RED, 'LCL', true)}
        {line(parameter.control_upper, YELLOW, '内控上', true)}
        {line(parameter.control_lower, YELLOW, '内控下', true)}
        <line x1={PL} y1={y(mean)} x2={CW - PR} y2={y(mean)} stroke={MEAN} strokeWidth="1.3" opacity="0.8" />
        <text x={CW - PR + 6} y={y(mean) + 3.5} fontSize="8.5" fill={MEAN} fontWeight="700">
          均值 {fmt(mean)}
        </text>

        <g clipPath="url(#cpp-trend-clip)">
          <path d={pathD} fill="none" stroke={BRAND} strokeWidth={strokeWidth} strokeLinejoin="round" />
          {points.map((point, index) => {
            if (index < zoom.start || index > zoom.end) return null
            if (point.judge === '正常') return null
            const color = point.judge === '超控制限' ? RED : ORANGE
            return (
              <circle
                key={`${point.batchNo}-${index}`}
                cx={x(index)}
                cy={y(point.value as number)}
                r={radius}
                fill={color}
                stroke="var(--brand-on-primary)"
                strokeWidth="1.2"
              />
            )
          })}

          {hovered && (
            <g>
              <line
                x1={x(hover as number)}
                y1={PT}
                x2={x(hover as number)}
                y2={CH - PB}
                stroke="var(--brand-border-tint)"
                strokeWidth="1"
                strokeDasharray="3 3"
              />
              <circle
                cx={x(hover as number)}
                cy={y(hovered.value as number)}
                r={radius + 1.4}
                fill={BRAND}
                stroke="var(--brand-on-primary)"
                strokeWidth="1.8"
              />
            </g>
          )}
        </g>

        {/* 批号标签放在裁剪组之外：标签画在绘图区下方，进裁剪组会被整段裁掉 */}
        {points.map((point, index) => {
          if (!labelSet.has(index)) return null
          return (
            <text
              key={`label-${index}`}
              x={x(index)}
              y={CH - 4}
              textAnchor="start"
              fontSize="7"
              fill="var(--text-secondary)"
              transform={`rotate(-75 ${x(index)} ${CH - 4})`}
            >
              {point.batchNo}
            </text>
          )
        })}

        <rect
          x={PL}
          y={PT}
          width={PLOT_W}
          height={PLOT_H}
          fill="transparent"
          onMouseMove={(event) => {
            // 拖动中鼠标经过图表不更新 hover，否则会边拖边弹批号
            if (dragRef.current.active) return
            const rect = event.currentTarget.getBoundingClientRect()
            const ratio = (event.clientX - rect.left) / rect.width
            const index = zoom.start + Math.round(ratio * (zoom.visible - 1))
            setHover(Math.max(zoom.start, Math.min(zoom.end, index)))
          }}
          onMouseLeave={() => setHover(null)}
        />
      </svg>

      {/* 常驻操作提示：让滚轮缩放/拖动随时可发现；缩放后追加倍率 */}
      <div className="pointer-events-none absolute right-3 top-1 flex items-center gap-1.5 text-[10px] text-[var(--text-tertiary)]">
        <span className="rounded bg-white/85 px-1.5 py-0.5">滚轮缩放 · 拖动平移</span>
        {zoom.isZoomed && (
          <span className="rounded bg-white/85 px-1.5 py-0.5 font-semibold text-[var(--brand-primary)]">
            x{zoom.zoomLevel.toFixed(1)}
          </span>
        )}
      </div>

      {zoom.isZoomed && (
        <button
          type="button"
          onClick={() => {
            zoom.reset()
            setHover(null)
          }}
          className="absolute right-3 top-6 cursor-pointer rounded border border-[var(--border-default)] bg-white px-2 py-0.5 text-[10.5px] font-semibold text-[var(--brand-primary)] hover:border-[var(--brand-border-tint)]"
        >
          重置
        </button>
      )}

      {hovered && (
        <div
          className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full rounded-lg bg-[var(--text-primary)] px-2 py-1 text-[10.5px] leading-[1.5] text-white shadow-[0_8px_20px_rgba(23,26,40,0.3)]"
          style={{
            left: `${(x(hover as number) / CW) * 100}%`,
            top: `${(y(hovered.value as number) / CH) * 100}%`,
            marginTop: '-6px',
          }}
        >
          <div className="font-bold">
            {hovered.batchNo} · {fmt(hovered.value)} {parameter.unit ?? ''}
          </div>
          <div className="text-[var(--text-disabled)]">{hovered.judge}</div>
        </div>
      )}
    </div>
  )
}

function AdjustModal({
  parameters,
  onClose,
  onSaved,
}: {
  parameters: CpvParameter[]
  onClose: () => void
  onSaved: () => void
}) {
  const [draft, setDraft] = useState(
    parameters.map((parameter) => ({
      id: parameter.id,
      name: parameter.name,
      unit: parameter.unit ?? '',
      lower: parameter.lower_limit,
      upper: parameter.upper_limit,
      controlLower: parameter.control_lower,
      controlUpper: parameter.control_upper,
      enabled: parameter.is_enabled,
    })),
  )
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function save() {
    setSaving(true)
    setError('')
    try {
      for (const row of draft) {
        await updateCpvParameter(row.id, {
          unit: row.unit || null,
          lower_limit: toNumber(row.lower),
          upper_limit: toNumber(row.upper),
          control_lower: toNumber(row.controlLower),
          control_upper: toNumber(row.controlUpper),
          is_enabled: row.enabled,
        })
      }
      onSaved()
    } catch (err) {
      console.error(err)
      setError(err instanceof Error ? err.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-sm">
      <div className="flex max-h-[88vh] w-[840px] max-w-[96vw] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <header className="border-b border-[var(--border-default)] bg-gradient-to-br from-[var(--brand-tint-hover)] to-[var(--brand-tint)] px-6 py-4">
          <h3 className="text-base font-extrabold text-[var(--text-primary)]">参数调整</h3>
          <p className="mt-1 text-[11.5px] text-[var(--text-secondary)]">参数名取自车间记录，只可调整单位、限值与是否考核</p>
        </header>
        <div className="flex-1 overflow-y-auto px-6 py-4">
          <table className="w-full border-collapse text-[12px]">
            <thead>
              <tr className="bg-[var(--bg-surface)] text-[var(--text-secondary)]">
                <th className="border-b border-[var(--border-default)] px-2 py-2 text-center font-bold">参数名</th>
                <th className="border-b border-[var(--border-default)] px-2 py-2 text-center font-bold">单位</th>
                <th className="border-b border-[var(--border-default)] px-2 py-2 text-center font-bold">控制下限</th>
                <th className="border-b border-[var(--border-default)] px-2 py-2 text-center font-bold">控制上限</th>
                <th className="border-b border-[var(--border-default)] px-2 py-2 text-center font-bold">内控下限</th>
                <th className="border-b border-[var(--border-default)] px-2 py-2 text-center font-bold">内控上限</th>
                <th className="border-b border-[var(--border-default)] px-2 py-2 text-center font-bold">考核</th>
              </tr>
            </thead>
            <tbody>
              {draft.map((row, index) => (
                <tr key={row.id} className={row.enabled ? '' : 'opacity-45'}>
                  <td className="border-b border-[var(--border-subtle)] px-2 py-1.5 text-center font-semibold text-[var(--text-primary)]">{row.name}</td>
                  <td className="border-b border-[var(--border-subtle)] px-2 py-1.5 text-center">
                    <input
                      value={row.unit}
                      onChange={(event) => patch(index, { unit: event.target.value })}
                      className="h-[30px] w-[74px] rounded-md border border-[var(--border-default)] px-1.5 text-center text-[12px] outline-none focus:border-[var(--brand-primary)]"
                    />
                  </td>
                  {(['lower', 'upper', 'controlLower', 'controlUpper'] as const).map((field) => (
                    <td key={field} className="border-b border-[var(--border-subtle)] px-2 py-1.5 text-center">
                      <input
                        value={row[field] === null || row[field] === undefined ? '' : String(row[field])}
                        onChange={(event) => patch(index, { [field]: event.target.value === '' ? null : Number(event.target.value) })}
                        className="h-[30px] w-[74px] rounded-md border border-[var(--border-default)] px-1.5 text-center text-[12px] outline-none focus:border-[var(--brand-primary)]"
                      />
                    </td>
                  ))}
                  <td className="border-b border-[var(--border-subtle)] px-2 py-1.5 text-center">
                    <input
                      type="checkbox"
                      checked={row.enabled}
                      onChange={(event) => patch(index, { enabled: event.target.checked })}
                      className="accent-[var(--brand-primary)]"
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {error && <div className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-600">{error}</div>}
        </div>
        <footer className="flex items-center justify-end gap-2.5 border-t border-[var(--border-default)] bg-[var(--bg-surface)] px-6 py-3.5">
          <span className="mr-auto text-[10.5px] text-[var(--text-tertiary)]">保存后超限判定即时重算</span>
          <button type="button" onClick={onClose} className="h-9 cursor-pointer rounded-[10px] border border-[var(--border-default)] bg-white px-4 text-[13px] font-semibold text-[var(--text-secondary)]">
            取消
          </button>
          <button
            type="button"
            onClick={save}
            disabled={saving}
            className="h-9 cursor-pointer rounded-[10px] px-4 text-[13px] font-semibold text-white"
            style={{ background: 'linear-gradient(135deg,var(--brand-hover),var(--brand-primary))' }}
          >
            {saving ? '保存中…' : '保存调整'}
          </button>
        </footer>
      </div>
    </div>
  )

  function patch(index: number, values: Partial<(typeof draft)[number]>) {
    setDraft((prev) => prev.map((row, rowIndex) => (rowIndex === index ? { ...row, ...values } : row)))
  }
}

function toNumber(value: number | null | undefined): number | null {
  if (value === null || value === undefined) return null
  return Number.isFinite(value) ? Number(value) : null
}
