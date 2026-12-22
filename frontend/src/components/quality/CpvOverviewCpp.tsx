import Link from 'next/link'
import type { CpvOverviewCppRow } from '@/types/quality-cpv'

interface Props {
  productId: string
  batchCount: number
  rows: CpvOverviewCppRow[]
}

const STATUS_TONE: Record<string, { bg: string; text: string }> = {
  正常: { bg: 'var(--ok-50)', text: 'var(--ok-600)' },
  超内控: { bg: 'var(--sem-warning-bg)', text: 'var(--warn-600)' },
  超控制限: { bg: 'var(--red-bg)', text: 'var(--red)' },
}

function fmtLimit(value: number | null): string {
  if (value === null || value === undefined) return '—'
  return String(Number(value.toFixed(4)))
}

/** 最近值统一保留两位小数 */
function fmtValue(value: string | null): string {
  if (value === null || value === undefined || value === '') return '—'
  const num = Number(value)
  if (!Number.isFinite(num)) return value
  return String(Math.round(num * 100) / 100)
}

function statText(row: CpvOverviewCppRow, batchCount: number): { text: string; tone: string; bold: boolean } {
  if (row.over_control > 0) {
    return { text: `超控制限 ${row.over_control} 批`, tone: 'var(--red)', bold: true }
  }
  if (row.over_internal > 0) {
    return { text: `超内控 ${row.over_internal} 批`, tone: 'var(--warn-600)', bold: true }
  }
  return { text: `${batchCount} 批全正常`, tone: 'var(--text-tertiary)', bold: false }
}

export function CpvOverviewCpp({ productId, batchCount, rows }: Props) {
  if (rows.length === 0) return null

  return (
    <div className="flex h-full min-h-0 flex-col border-t border-dashed border-[var(--brand-tint-hover)] pt-2.5">
      <div className="mb-1 flex shrink-0 items-center gap-2">
        <span className="text-[12px] font-extrabold tracking-[0.08em] text-[var(--text-secondary)]">参数监控速览</span>
        <span className="cpv-num ml-auto text-[11px] text-[var(--text-tertiary)]">{batchCount} 批全库数据 · 点行看参数</span>
      </div>

      {/* 行数随参数变化：在可用高度内均匀摊开，首末行贴住速览区上下边 */}
      <div className="flex min-h-0 flex-1 flex-col justify-between">
        {rows.map((row) => {
          const tone = STATUS_TONE[row.status] ?? STATUS_TONE['正常']
          const stat = statText(row, batchCount)
          const range = `${fmtLimit(row.lower_limit)} ~ ${fmtLimit(row.upper_limit)}${row.unit ? ` ${row.unit}` : ''}`

          return (
            <Link
              key={row.id}
              href={`/quality/cpv/${productId}/cpp?param=${row.id}`}
              title={`内控 ${fmtLimit(row.control_lower)} ~ ${fmtLimit(row.control_upper)}${row.unit ? ` ${row.unit}` : ''} · 点击查看参数分析`}
              className="grid shrink-0 grid-cols-[1fr_auto_52px] items-center gap-2.5 rounded-lg px-2.5 py-2 transition-colors hover:bg-[var(--bg-surface)]"
            >
              <span className="flex min-w-0 flex-col gap-[2px]">
                <span className="truncate text-[14px] font-semibold text-[var(--text-primary)]">{row.name}</span>
                <span className="cpv-num truncate text-[11px] text-[var(--text-tertiary)]">
                  控制限 {range} ·{' '}
                  <span style={{ color: stat.tone, fontWeight: stat.bold ? 600 : 400 }}>{stat.text}</span>
                </span>
              </span>

              <span className="cpv-num whitespace-nowrap text-right text-[16.5px] font-extrabold text-[var(--text-primary)]">
                {fmtValue(row.last_value)}
                {row.unit && <span className="ml-0.5 text-[10px] font-semibold text-[var(--text-tertiary)]">{row.unit}</span>}
              </span>

              <span
                className="rounded-full py-[3px] text-center text-[11px] font-extrabold"
                style={{ background: tone.bg, color: tone.text }}
              >
                {row.status}
              </span>
            </Link>
          )
        })}
      </div>
    </div>
  )
}
