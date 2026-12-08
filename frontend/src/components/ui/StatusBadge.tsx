'use client'

import type { ReactNode } from 'react'

export type StatusTone = 'success' | 'warning' | 'error' | 'info' | 'brand' | 'neutral'

export interface StatusBadgeProps {
  tone?: StatusTone
  children: ReactNode
  /** 是否隐藏左侧语义圆点 */
  hideDot?: boolean
  className?: string
}

const TONE_CLASS: Record<StatusTone, string> = {
  success: 'bg-[var(--sem-success-bg)] text-[var(--sem-success)] border-[var(--sem-success-bd)]',
  warning: 'bg-[var(--sem-warning-bg)] text-[var(--sem-warning)] border-[var(--sem-warning-bd)]',
  error: 'bg-[var(--sem-error-bg)] text-[var(--sem-error)] border-[var(--sem-error-bd)]',
  info: 'bg-[var(--sem-info-bg)] text-[var(--sem-info)] border-[var(--sem-info-bd)]',
  brand: 'bg-[var(--brand-tint)] text-[var(--brand-primary)] border-[var(--brand-border-tint)]',
  neutral: 'bg-[var(--sem-neutral-bg)] text-[var(--sem-neutral)] border-[var(--sem-neutral-bd)]',
}

/**
 * 全站统一状态徽标（亮/暗双模式高对比度）
 */
export function StatusBadge({
  tone = 'neutral',
  children,
  hideDot = false,
  className = '',
}: StatusBadgeProps) {
  return (
    <span
      className={`inline-flex h-[22px] items-center gap-1.5 whitespace-nowrap rounded-[5px] border px-2 text-[12px] font-medium leading-none ${TONE_CLASS[tone]} ${className}`}
    >
      {!hideDot && (
        <span
          aria-hidden="true"
          className="h-1.5 w-1.5 shrink-0 rounded-full bg-current"
        />
      )}
      {children}
    </span>
  )
}
