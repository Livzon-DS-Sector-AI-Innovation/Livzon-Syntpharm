'use client'

import type { ReactNode } from 'react'
import { Card, Typography } from 'antd'
import { AnimatedNumber } from './AnimatedNumber'

export type StatTone = 'default' | 'brand' | 'crimson' | 'success' | 'warning' | 'error'

export interface StatCardProps {
  label: string
  value: ReactNode
  /** 单位或后缀（如 "+"、"%"、"台"） */
  suffix?: ReactNode
  /** 右侧微图标 */
  icon?: ReactNode
  /** 语义高亮色调 */
  tone?: StatTone
  /** 可选激活态（用作筛选卡联动时） */
  active?: boolean
  /** 可选点击事件 */
  onClick?: () => void
  /** 是否对纯数字值启用平滑递增动效（默认关闭，保证 B 端指标即刻可读） */
  animate?: boolean
  /** 数值下方补充说明（口径、构成等），弱化展示 */
  hint?: ReactNode
  /** 卡片底部操作区（如「查看台账 →」） */
  footer?: ReactNode
  className?: string
}

const VALUE_TONE_CLASS: Record<StatTone, string> = {
  default: 'text-[var(--ant-color-text)]',
  brand: 'text-[var(--ant-color-primary)]',
  crimson: 'text-[var(--ant-color-error)]',
  success: 'text-[var(--ant-color-success)]',
  warning: 'text-[var(--ant-color-warning)]',
  error: 'text-[var(--ant-color-error)]',
}

/**
 * KPI 指标卡（Ant Design Card + 原生排版）。
 */
export function StatCard({
  label,
  value,
  suffix,
  icon,
  tone = 'default',
  active = false,
  onClick,
  animate = false,
  hint,
  footer,
  className = '',
}: StatCardProps) {
  const renderedValue =
    animate && typeof value === 'number' && Number.isFinite(value) ? (
      <AnimatedNumber value={value} />
    ) : (
      value
    )

  return (
    <Card
      size="small"
      hoverable={Boolean(onClick)}
      onClick={onClick}
      className={className}
      style={active ? { borderColor: 'var(--ant-color-primary)' } : undefined}
    >
      <div className="flex items-center justify-between gap-2">
        <Typography.Text type="secondary" ellipsis>
          {label}
        </Typography.Text>
        {icon}
      </div>
      <div className="mt-2 flex items-baseline gap-1">
        <span className={`text-2xl font-semibold tabular-nums ${VALUE_TONE_CLASS[tone]}`}>
          {renderedValue}
        </span>
        {suffix && <Typography.Text type="secondary">{suffix}</Typography.Text>}
      </div>
      {hint && (
        <div className="mt-1 text-[length:var(--fs-caption)] leading-5 text-[var(--ant-color-text-tertiary)]">
          {hint}
        </div>
      )}
      {footer && <div className="mt-2 text-[length:var(--fs-caption)]">{footer}</div>}
    </Card>
  )
}

export function StatRow({
  children,
  columns = 4,
  className = '',
}: {
  children: ReactNode
  columns?: 2 | 3 | 4 | 5
  className?: string
}) {
  const colClass: Record<2 | 3 | 4 | 5, string> = {
    2: 'grid-cols-1 sm:grid-cols-2',
    3: 'grid-cols-1 sm:grid-cols-3',
    4: 'grid-cols-2 lg:grid-cols-4',
    5: 'grid-cols-2 md:grid-cols-3 xl:grid-cols-5',
  }

  return <div className={`grid gap-4 ${colClass[columns]} ${className}`}>{children}</div>
}