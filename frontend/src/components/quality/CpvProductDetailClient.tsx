'use client'

import Link from 'next/link'
import { CpvOverviewCqa } from '@/components/quality/CpvOverviewCqa'
import { CpvOverviewCpp } from '@/components/quality/CpvOverviewCpp'
import type { CpvCqaChipsData, CpvOverview, CpvParameter, CpvProduct, CpvProductWithStats } from '@/types/quality-cpv'

interface CpvProductDetailClientProps {
  productId: string
  product: CpvProduct
  cppParams: CpvParameter[]
  cppBatchCount: number
  cppLastBatch: string | null
  cqaChips: CpvCqaChipsData | null
  stats: CpvProductWithStats | null
  overview: CpvOverview | null
}

export function CpvProductDetailClient({
  productId,
  product,
  cppParams,
  cppBatchCount,
  cppLastBatch,
  // 保留入参以兼容现有调用：CQA 指标已改由 stats 提供
  cqaChips: _cqaChips,
  stats,
  overview,
}: CpvProductDetailClientProps) {
  const abbr = stats?.abbr ?? product.name.slice(0, 2)
  const stdCodes = stats?.std_codes ?? []
  // CQA 三格统一口径：绑定标准 / 该标准下去重批号数 / 最近入库批次
  const cqaBatchCount = stats?.cqa_batch_count ?? 0
  const cqaLastBatch = stats?.last_batch_no ?? null
  // 有绑定的标准、或有工艺参数，才算「数据在库」
  const hasData = stdCodes.length > 0 || cppParams.length > 0

  return (
    <div className="space-y-3">
      <nav className="flex items-center gap-1.5 text-xs text-[var(--text-tertiary)]">
        <Link href="/quality/cpv" className="font-semibold text-[var(--brand-primary)] hover:opacity-75">
          持续工艺确认
        </Link>
        <span>›</span>
        <b className="text-[var(--text-secondary)]">{product.name}</b>
      </nav>

      <section className="cpv-rise flex flex-wrap items-center gap-4 rounded-[14px] border border-[var(--border-default)] bg-white px-5 py-3.5 shadow-[0_1px_2px_rgba(31,41,55,0.05),0_4px_14px_rgba(31,41,55,0.04)]">
        <span
          className="flex h-[46px] w-[46px] items-center justify-center rounded-xl text-[15px] font-extrabold text-white"
          style={{ background: 'linear-gradient(135deg,var(--brand-primary),var(--brand-hover))' }}
        >
          {abbr}
        </span>
        <div>
          <div className="flex flex-wrap items-center gap-2.5 text-lg font-extrabold tracking-tight text-[var(--text-primary)]">
            {product.name}
            <span
              className={`rounded-full border px-2.5 py-[3px] text-[10.5px] font-bold ${
                hasData
                  ? 'border-[var(--sem-success-bd)] bg-[var(--ok-50)] text-[var(--ok-600)]'
                  : 'border-[var(--border-default)] bg-[var(--border-subtle)] text-[var(--text-tertiary)]'
              }`}
            >
              {hasData ? '数据在库' : '数据待补充'}
            </span>
            <span className="flex flex-wrap items-center gap-[7px]">
              {stdCodes.map((code) => (
                <span
                  key={code}
                  className="rounded-[7px] border border-[var(--brand-tint)] bg-[var(--brand-tint)] px-2.5 py-1 text-[11px] font-bold tracking-[0.04em] text-[var(--brand-primary)]"
                >
                  {code}
                </span>
              ))}
            </span>
          </div>
        </div>

        <div className="ml-auto flex flex-wrap gap-[26px]">
          {stdCodes.length > 0 ? (
            <>
              <Meta value={stdCodes.join('、')} label="已绑定标准" />
              <Meta value={cqaBatchCount} unit=" 批" label="在库批次" />
              <Meta value={cqaLastBatch ?? '—'} label="最近入库批次" />
            </>
          ) : (
            <Meta value="未绑定标准" label="CQA" />
          )}
        </div>
      </section>

      <div className="grid grid-cols-1 gap-3.5 min-[1100px]:grid-cols-2">
        <GateCard
          href={`/quality/cpv/${productId}/cpp`}
          title="CPP 工艺参数"
          en="CRITICAL PROCESS PARAMETERS"
          desc="车间生产参数的上传、管理与趋势监控。数据来自车间 Excel 导入，自动识别批号、生产日期与控制限列。"
          color="linear-gradient(135deg,var(--brand-hover),var(--brand-hover))"
          icon={<CppIcon />}
          metrics={[
            { value: cppParams.length, unit: ' 项', label: '考核项目' },
            { value: cppBatchCount, unit: ' 批', label: 'CPP 批次' },
            { value: cppLastBatch ?? '—', label: 'CPP 最近批次' },
          ]}
          actionLabel="进入管理"
          extraHref={`/quality/cpv/${productId}/cpp?upload=1`}
          extraLabel="上传 Excel"
        >
          {overview?.cpp ? (
            <CpvOverviewCpp
              productId={productId}
              batchCount={overview.cpp.batch_count}
              rows={overview.cpp.rows}
            />
          ) : null}
        </GateCard>

        <GateCard
          href={`/quality/cpv/${productId}/cqa`}
          title="CQA 质量属性"
          en="CRITICAL QUALITY ATTRIBUTES"
          desc="按关键质量属性逐项输出描述性统计、过程能力评级、趋势图与 AI 分析报告。数据自动同步自检验台账。"
          color="linear-gradient(135deg,var(--brand-primary),var(--brand-hover))"
          icon={<CqaIcon />}
          metrics={
            stdCodes.length > 0
              ? [
                  { value: stdCodes.join('、'), label: '已绑定标准' },
                  { value: cqaBatchCount, unit: ' 批', label: '在库批次' },
                  { value: cqaLastBatch ?? '—', label: '最近入库批次' },
                ]
              : [{ value: '—', label: '尚未绑定标准' }]
          }
          actionLabel="进入 CQA 参数"
        >
          {overview?.cqa && overview.cqa.rows.length > 0 ? (
            <CpvOverviewCqa
              productId={productId}
              standardCode={overview.cqa.standard_code}
              batchCount={overview.cqa.batch_count}
              rows={overview.cqa.rows}
            />
          ) : (
            <p className="py-3 text-center text-[11.5px] text-[var(--text-tertiary)]">
              还没有绑定质量标准，进入后点「＋ 添加标准」勾选考察项
            </p>
          )}
        </GateCard>
      </div>
    </div>
  )
}

function Meta({ value, unit, label }: { value: number | string; unit?: string; label: string }) {
  return (
    <div>
      <div className="text-[17px] font-extrabold leading-tight tracking-tight text-[var(--text-primary)]">
        {value}
        {unit && <small className="ml-0.5 text-[11px] font-semibold text-[var(--text-tertiary)]">{unit}</small>}
      </div>
      <div className="mt-0.5 whitespace-nowrap text-[10.5px] text-[var(--text-tertiary)]">{label}</div>
    </div>
  )
}

function GateCard({
  href,
  title,
  en,
  desc,
  color,
  icon,
  metrics,
  actionLabel,
  extraHref,
  extraLabel,
  children,
}: {
  href: string
  title: string
  en: string
  desc: string
  color: string
  icon: React.ReactNode
  metrics: Array<{ value: number | string; unit?: string; label: string }>
  actionLabel: string
  extraHref?: string
  extraLabel?: string
  /** 三字段统计行与按钮区之间的速览插槽 */
  children?: React.ReactNode
}) {
  return (
    <section className="cpv-rise group relative flex h-full flex-col overflow-hidden rounded-[14px] border border-[var(--border-default)] bg-white px-5 pb-3.5 pt-4 shadow-[0_1px_2px_rgba(31,41,55,0.05),0_4px_14px_rgba(31,41,55,0.04)] transition hover:-translate-y-0.5 hover:border-[var(--brand-border-tint)] hover:shadow-[0_2px_4px_rgba(31,41,55,0.05),0_12px_28px_rgba(31,41,55,0.08)]">
      {/* 设计稿：hover 时左侧渐变竖条显现 */}
      <span className="absolute inset-y-0 left-0 w-[3.5px] bg-gradient-to-b from-[var(--brand-primary)] to-[var(--brand-hover)] opacity-0 transition-opacity duration-150 group-hover:opacity-100" />
      <div className="flex items-center gap-3">
        <span
          className="flex h-11 w-11 flex-none items-center justify-center rounded-xl text-white"
          style={{ background: color }}
        >
          {icon}
        </span>
        <div>
          <h2
            className="text-[17px] font-black tracking-tight text-black"
            style={{ fontWeight: 900, WebkitTextStroke: '0.2px currentColor' }}
          >
            {title}
          </h2>
          <div className="mt-0.5 text-[10px] font-bold tracking-[0.09em] text-[var(--text-tertiary)]">{en}</div>
        </div>
      </div>

      <p className="mb-4 mt-2.5 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">{desc}</p>

      <div className="mb-3 flex gap-[26px] border-t border-dashed border-[var(--brand-tint-hover)] py-3">
        {metrics.map((metric) => (
          <div key={metric.label}>
            <div className="text-[16.5px] font-extrabold tracking-tight text-[var(--text-primary)]">
              {metric.value}
              {metric.unit && <small className="ml-0.5 text-[11px] font-semibold text-[var(--text-tertiary)]">{metric.unit}</small>}
            </div>
            <div className="mt-0.5 whitespace-nowrap text-[10.5px] text-[var(--text-tertiary)]">{metric.label}</div>
          </div>
        ))}
      </div>

      {/* 速览区吃掉中间剩余高度，行在其中均匀分布；按钮始终贴底 */}
      <div className="min-h-0 flex-1">{children}</div>

      <div className="mt-auto flex items-center gap-2.5">
        <Link
          href={href}
          className="inline-flex h-9 items-center rounded-[10px] bg-[var(--brand-primary)] px-4 text-[13px] font-semibold !text-white shadow-[0_5px_15px_rgba(79,70,201,0.28)] transition-all hover:-translate-y-[1.5px] hover:shadow-[0_9px_20px_rgba(79,70,201,0.34)]"
          style={{ background: 'linear-gradient(135deg,var(--brand-hover),var(--brand-primary))', color: 'var(--brand-on-primary)' }}
        >
          {actionLabel}
        </Link>
        {extraHref && (
          <Link
            href={extraHref}
            className="inline-flex h-9 items-center rounded-[10px] border border-[var(--border-default)] bg-white px-4 text-[13px] font-semibold text-[var(--text-secondary)] transition-all hover:border-[var(--brand-border-tint)] hover:bg-[var(--bg-surface)] hover:text-[var(--brand-primary)]"
          >
            {extraLabel}
          </Link>
        )}
        <span className="ml-auto text-sm font-bold text-[var(--text-disabled)] transition group-hover:translate-x-1 group-hover:text-[var(--brand-primary)]">
          →
        </span>
      </div>
    </section>

  )
}

function CppIcon() {
  return (
    <svg width="21" height="21" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="10" cy="10" r="2.6" />
      <path d="M10 2.5v2M10 15.5v2M2.5 10h2M15.5 10h2M4.7 4.7l1.4 1.4M13.9 13.9l1.4 1.4M15.3 4.7l-1.4 1.4M6.1 13.9l-1.4 1.4" />
    </svg>
  )
}

function CqaIcon() {
  return (
    <svg width="21" height="21" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M8 2.5h4M9 2.5v5.2L4.2 15a2 2 0 0 0 1.8 2.9h8a2 2 0 0 0 1.8-2.9L11 7.7V2.5" />
      <path d="M6.5 13h7" />
    </svg>
  )
}
