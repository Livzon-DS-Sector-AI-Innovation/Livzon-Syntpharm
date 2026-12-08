'use client'

import type { ReactNode } from 'react'
import Link from 'next/link'

export interface BreadcrumbItem {
  label: string
  href?: string
}

export interface PageHeaderProps {
  /** 语义化主标题（强制 <h1>，保障可访问性与 E2E heading 断言） */
  title: ReactNode
  /** 标题右侧极简数量标或状态徽标 */
  badge?: ReactNode
  /** 可选极简副信息（遵循去提示语原则，仅在确有业务上下文时传简短一行） */
  subtitle?: ReactNode
  /** 子页/详情页面包屑 */
  breadcrumbs?: BreadcrumbItem[]
  /** 左侧额外元信息（如单号、日期等） */
  meta?: ReactNode
  /** 右侧主操作区（建议至多 1 个 Primary 按钮） */
  actions?: ReactNode
  /** 底部可选内嵌页签（如 Tabs 或分段筛选条） */
  footer?: ReactNode
  /** 是否显示底部细分割线，默认 false（保持通透无生硬实线） */
  divider?: boolean
  className?: string
}

/**
 * IntelliOne 全站极简骨架页头。
 * 去除旧版渐变横幅与生硬分割线，聚焦标题、层级导航与核心操作。
 */
export function PageHeader({
  title,
  badge,
  subtitle,
  breadcrumbs,
  meta,
  actions,
  footer,
  divider = false,
  className = '',
}: PageHeaderProps) {
  return (
    <header
      className={`${divider ? 'border-b border-[var(--border-subtle)] pb-3.5' : 'pb-0.5'} ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          {breadcrumbs && breadcrumbs.length > 0 && (
            <nav
              aria-label="面包屑导航"
              className="mb-1 flex flex-wrap items-center gap-1.5 text-[12px] text-[var(--text-tertiary)]"
            >
              {breadcrumbs.map((crumb, idx) => {
                const isLast = idx === breadcrumbs.length - 1
                return (
                  <span key={`${crumb.label}-${idx}`} className="inline-flex items-center gap-1.5">
                    {idx > 0 && <span aria-hidden="true">/</span>}
                    {crumb.href && !isLast ? (
                      <Link
                        href={crumb.href}
                        className="transition-colors hover:text-[var(--brand-primary)]"
                      >
                        {crumb.label}
                      </Link>
                    ) : (
                      <span className={isLast ? 'font-medium text-[var(--text-secondary)]' : ''}>
                        {crumb.label}
                      </span>
                    )}
                  </span>
                )
              })}
            </nav>
          )}

          <div className="flex flex-wrap items-center gap-2.5">
            <span aria-hidden="true" className="io-page-title-accent" />
            <h1 className="m-0 text-[20px] font-semibold leading-tight tracking-tight text-[var(--text-primary)] md:text-[22px]">
              {title}
            </h1>
            {badge}
          </div>

          {subtitle && (
            <p className="mt-1 mb-0 text-[13px] leading-relaxed text-[var(--text-secondary)]">
              {subtitle}
            </p>
          )}

          {meta && (
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[12px] text-[var(--text-tertiary)]">
              {meta}
            </div>
          )}
        </div>

        {actions && (
          <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>
        )}
      </div>

      {footer && <div className="mt-3">{footer}</div>}
    </header>
  )
}
