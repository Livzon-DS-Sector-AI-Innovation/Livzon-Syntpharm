import Link from 'next/link'
import { cpkBarWidth, toneOf } from '@/lib/cpv/grade-tone'
import type { CpvOverviewCqaRow } from '@/types/quality-cpv'

interface Props {
  productId: string
  standardCode: string
  batchCount: number
  rows: CpvOverviewCqaRow[]
}

function fmt(value: number | null): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—'
  return value.toFixed(2)
}

export function CpvOverviewCqa({ productId, standardCode, batchCount, rows }: Props) {
  if (rows.length === 0) return null

  return (
    <div className="flex h-full min-h-0 flex-col border-t border-dashed border-[var(--brand-tint-hover)] pt-2.5">
      <div className="mb-1 flex shrink-0 items-center gap-2">
        <span className="text-[12px] font-extrabold tracking-[0.08em] text-[var(--text-secondary)]">过程能力速览 · CPK</span>
        <span className="cpv-num ml-auto text-[11px] text-[var(--text-tertiary)]">
          {batchCount} 批全库数据 · 刻度 1.0/1.33 · 点行看单项
        </span>
      </div>

      {/* 行数随考察项变化：在可用高度内均匀摊开，首末行贴住速览区上下边 */}
      <div className="flex min-h-0 flex-1 flex-col justify-between">
        {rows.map((row) => {
          const href = row.item_id
            ? `/quality/cpv/${productId}/cqa?std=${encodeURIComponent(standardCode || '')}&item=${row.item_id}`
            : `/quality/cpv/${productId}/cqa`
          const tone = toneOf(row.grade)

          if (!row.is_quant) {
            const allOk = row.qual_bad === 0 && row.qual_total > 0
            return (
              <Link
                key={row.name}
                href={href}
                className="grid shrink-0 grid-cols-[1fr_auto_52px] items-center gap-2.5 rounded-lg px-2.5 py-1.5 transition-colors hover:bg-[var(--bg-surface)]"
              >
                <span className="truncate text-[14px] font-semibold text-[var(--text-primary)]">{row.name}</span>
                <span className="cpv-num whitespace-nowrap text-right text-[12px]">
                  {row.qual_total === 0 ? (
                    <span className="text-[var(--text-tertiary)]">暂无记录</span>
                  ) : allOk ? (
                    <span className="font-bold text-[var(--ok-600)]">
                      ✓ {row.qual_ok}/{row.qual_total} 符合
                    </span>
                  ) : (
                    <span className="font-bold text-[var(--red)]">✗ {row.qual_bad} 批不符合</span>
                  )}
                </span>
                <span className="rounded-full bg-[var(--border-subtle)] py-[3px] text-center text-[11px] font-extrabold text-[var(--text-tertiary)]">
                  定性
                </span>
              </Link>
            )
          }

          const hasCpk = row.cpk !== null && row.grade !== null
          const tooltip = [
            row.item_count > 1 && row.item_name ? `取子项最差 · ${row.item_name}` : null,
            row.cp !== null ? `Cp ${fmt(row.cp)}` : null,
            `Cpk ${fmt(row.cpk)}`,
            '刻度线 1.0 / 1.33',
            '点击查看单项分析',
          ]
            .filter(Boolean)
            .join(' · ')

          return (
            <Link
              key={row.name}
              href={href}
              title={tooltip}
              className="grid shrink-0 grid-cols-[1fr_108px_auto_52px] items-center gap-2.5 rounded-lg px-2.5 py-1.5 transition-colors hover:bg-[var(--bg-surface)]"
            >
              <span className="flex min-w-0 items-center gap-1.5">
                <span className="truncate text-[14px] font-semibold text-[var(--text-primary)]">{row.name}</span>
                {row.item_count > 1 && (
                  <span className="cpv-num rounded-[5px] bg-[var(--brand-tint)] px-[4.5px] py-[1px] text-[10px] font-extrabold text-[var(--text-tertiary)]">
                    {row.item_count}
                  </span>
                )}
              </span>

              <span className="relative block h-[7px] w-full rounded-[3.5px] bg-[var(--brand-tint-hover)]">
                {hasCpk ? (
                  <span
                    className="absolute inset-y-0 left-0 rounded-[3.5px]"
                    style={{ width: cpkBarWidth(row.cpk), background: tone.bar }}
                  />
                ) : null}
                <span className="absolute top-[-2.5px] h-[12px] w-[1.5px] bg-[var(--brand-border-tint)]" style={{ left: '50%' }} />
                <span className="absolute top-[-2.5px] h-[12px] w-[1.5px] bg-[var(--brand-border-tint)]" style={{ left: '66.5%' }} />
              </span>

              <span
                className="cpv-num text-right text-[16.5px] font-extrabold tracking-tight"
                style={{ color: tone.text }}
              >
                {hasCpk ? fmt(row.cpk) : '—'}
              </span>

              <span
                className="rounded-full py-[3px] text-center text-[11px] font-extrabold"
                style={{ background: tone.badgeBg, color: tone.badgeText }}
              >
                {hasCpk ? row.grade : '不评级'}
              </span>
            </Link>
          )
        })}
      </div>
    </div>
  )
}
