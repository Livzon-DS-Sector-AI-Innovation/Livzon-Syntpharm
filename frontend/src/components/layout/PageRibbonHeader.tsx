'use client'

import type { ReactNode } from 'react'
import Link from 'next/link'

export interface RibbonBreadcrumbItem {
  label: string
  href?: string
}

interface PageRibbonHeaderProps {
  /** 语义化主标题（渲染为 <h1>，与 E2E heading 断言保持一致） */
  title: ReactNode
  /** 标题旁可选极简状态徽标 */
  badge?: ReactNode
  /** 可选副说明（新设计规范下建议省略，保持页面精简） */
  description?: ReactNode
  /** 详情/子表单页可选面包屑 */
  breadcrumbs?: RibbonBreadcrumbItem[]
  /** 左侧额外元信息 */
  meta?: ReactNode
  /** 右侧主操作区 */
  actions?: ReactNode
  /** 额外容器样式 */
  className?: string
}

/**
 * 向下兼容页头组件（已升级为 IntelliOne 极简扁平页头风格，去除点阵/斜纹/渐变底）。
 * 新页面推荐直接使用 `@/components/ui` 中的 `PageHeader`。
 */
export function PageRibbonHeader({
  title,
  badge,
  description,
  breadcrumbs,
  meta,
  actions,
  className = '',
}: PageRibbonHeaderProps) {
  return (
    <header
      className={`flex flex-wrap items-center justify-between gap-3 pb-1 ${className}`}
    >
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
          <h1 className="m-0 text-[20px] font-semibold leading-tight tracking-tight text-[var(--text-primary)] md:text-[22px]">
            {title}
          </h1>
          {badge}
        </div>

        {description && (
          <p className="mt-1 mb-0 text-[13px] leading-relaxed text-[var(--text-secondary)]">
            {description}
          </p>
        )}

        {meta && (
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[12px] text-[var(--text-tertiary)]">
            {meta}
          </div>
        )}
      </div>

      {actions && (
        <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>
      )}
    </header>
  )
}
