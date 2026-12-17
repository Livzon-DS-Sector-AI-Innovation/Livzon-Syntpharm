'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { dotRadius, lineWidth, visibleLabelIndexes } from '@/lib/cpv/trend-labels'
import { useTrendZoom } from '@/lib/cpv/use-trend-zoom'
import type { CpvCqaItem, CpvCqaPoint, CpvCqaStats } from '@/types/quality-cpv'

interface CpvCqaTrendChartProps {
  item: CpvCqaItem
  series: CpvCqaPoint[]
  stats: CpvCqaStats | null
}

const CW = 920
const CH = 200
const PL = 46
const PR = 58
const PT = 10
const PB = 70
const PLOT_W = CW - PL - PR
const PLOT_H = CH - PT - PB

const RED = 'var(--red)'
const ORANGE = 'var(--warn-600)'
const YELLOW = 'var(--warn-600)'
const MEAN = 'var(--text-tertiary)'
const BRAND = 'var(--brand-primary)'

function fmt(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—'
  return String(Math.round(value * 100) / 100)
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value))
}

export function CpvCqaTrendChart({ item, series, stats }: CpvCqaTrendChartProps) {
  const [hover, setHover] = useState<number | null>(null)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const svgRef = useRef<SVGSVGElement | null>(null)
  const dragRef = useRef<{ active: boolean; lastX: number }>({ active: false, lastX: 0 })
  const [dragging, setDragging] = useState(false)

  const points = useMemo(() => series.filter((point) => point.value !== null), [series])
  const zoom = useTrendZoom(points.length)
  // 解构出 zoomAt 作为依赖项：它是 useCallback 稳定引用，避免每次缩放都重绑监听
  const { zoomAt } = zoom

  const domain = useMemo(() => {
    const values: number[] = points.map((point) => point.value as number)
    const limits = [item.lsl, item.usl, item.internal_lower, item.internal_upper, stats?.mean ?? null].filter(
      (value): value is number => value !== null && value !== undefined,
    )
    const all = [...values, ...limits]
    if (all.length === 0) return [0, 1] as const
    let low = Math.min(...all)
    let high = Math.max(...all)
    if (low === high) {
      low -= 1
      high += 1
    }
    const pad = (high - low) * 0.08
    return [low - pad, high + pad] as const
  }, [points, item, stats])

  const y = useCallback(
    (value: number) => PT + (1 - (value - domain[0]) / (domain[1] - domain[0])) * PLOT_H,
    [domain],
  )

  // 只对可见区间做横向映射，缩放/平移时纵轴不动
  const x = useCallback(
    (index: number) => {
      const span = zoom.visible - 1
      if (span <= 0) return PL + PLOT_W / 2
      return PL + ((index - zoom.start) / span) * PLOT_W
    },
    [zoom.start, zoom.visible],
  )

  // 滚轮缩放：监听挂在整块图表容器上（含四周留白），依赖只用稳定的 zoomAt，
  // 避免每次缩放都解绑重绑导致事件落空；非 passive 才能阻止页面跟着滚。
  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const handler = (event: WheelEvent) => {
      event.preventDefault()
      const svg = svgRef.current
      const rect = (svg ?? container).getBoundingClientRect()
      const xInView = ((event.clientX - rect.left) / rect.width) * CW
      zoomAt(clamp01((xInView - PL) / PLOT_W), event.deltaY < 0 ? 1.15 : 1 / 1.15)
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
    const deltaPx = ((event.clientX - dragRef.current.lastX) / rect.width) * CW
    dragRef.current.lastX = event.clientX
    zoom.panByRatio(-deltaPx / PLOT_W)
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

  if (points.length === 0) {
    return (
      <div className="flex h-[150px] items-center justify-center text-[12px] text-[var(--text-tertiary)]">
        当前筛选范围内无数据
      </div>
    )
  }

  const labelSet = visibleLabelIndexes(zoom.start, zoom.end, PLOT_W)
  const radius = dotRadius(zoom.visible)
  const strokeWidth = lineWidth(zoom.visible)
  // 拖动期间不显示任何悬停反馈（十字线/高亮点/气泡）
  const hovered = !dragging && hover !== null && hover >= zoom.start && hover <= zoom.end ? points[hover] : null

  // 折线多带前后各一个点，平移时线段不会被截断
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
          <clipPath id="cqa-trend-clip">
            <rect x={PL} y={PT} width={PLOT_W} height={PLOT_H} />
          </clipPath>
        </defs>

        {[0, 1, 2, 3, 4].map((grid) => {
          const value = domain[0] + ((domain[1] - domain[0]) * grid) / 4
          const gy = y(value)
          return (
            <g key={grid}>
              <line x1={PL} y1={gy} x2={CW - PR} y2={gy} stroke="var(--brand-tint-hover)" strokeWidth="1" />
              <text x={PL - 8} y={gy + 3.5} textAnchor="end" fontSize="8.5" fill="var(--text-tertiary)">
                {fmt(value)}
              </text>
            </g>
          )
        })}

        <ReferenceLine value={item.usl} color={RED} label="USL" y={y} />
        <ReferenceLine value={item.lsl} color={RED} label="LSL" y={y} />
        <ReferenceLine value={item.internal_upper} color={YELLOW} label="内控上" y={y} />
        <ReferenceLine value={item.internal_lower} color={YELLOW} label="内控下" y={y} />
        {stats?.mean !== null && stats?.mean !== undefined && (
          <g>
            <line x1={PL} y1={y(stats.mean)} x2={CW - PR} y2={y(stats.mean)} stroke={MEAN} strokeWidth="1.3" opacity="0.8" />
            <text x={CW - PR + 6} y={y(stats.mean) + 3.5} fontSize="8.5" fill={MEAN} fontWeight="700">
              均值 {fmt(stats.mean)}
            </text>
          </g>
        )}

        <g clipPath="url(#cqa-trend-clip)">
          <path
            d={pathD}
            fill="none"
            stroke={BRAND}
            strokeWidth={strokeWidth}
            strokeLinejoin="round"
            strokeLinecap="round"
          />

          {points.map((point, index) => {
            if (index < zoom.start || index > zoom.end) return null
            if (point.judge === '正常') return null
            const color = point.judge === '超法定' ? RED : point.judge === '超内控' ? ORANGE : YELLOW
            return (
              <circle
                key={`${point.batch_no}-${index}`}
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
              {point.batch_no}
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
            {hovered.batch_no} · {fmt(hovered.value)} {item.unit ?? ''}
          </div>
          <div className="text-[var(--text-disabled)]">
            {hovered.production_date ?? '无生产日期'} · {hovered.judge}
          </div>
        </div>
      )}
    </div>
  )
}

function ReferenceLine({
  value,
  color,
  label,
  y,
}: {
  value: number | null
  color: string
  label: string
  y: (value: number) => number
}) {
  if (value === null || value === undefined) return null
  const lineY = y(value)
  return (
    <g>
      <line
        x1={PL}
        y1={lineY}
        x2={CW - PR}
        y2={lineY}
        stroke={color}
        strokeWidth="1.5"
        strokeDasharray={label.startsWith('内控') ? '4 4' : '7 5'}
        opacity="0.85"
      />
      <text x={CW - PR + 6} y={lineY + 3.5} fontSize="8.5" fill={color} fontWeight="700">
        {label} {fmt(value)}
      </text>
    </g>
  )
}
