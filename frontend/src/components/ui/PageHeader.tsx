'use client'

import type { ReactNode } from 'react'
import Link from 'next/link'
import { Breadcrumb, Divider, Flex, Typography } from 'antd'
import {
  useBreadcrumbItems,
  useHasBreadcrumbProvider,
} from '@/components/layout/BreadcrumbContext'

export interface BreadcrumbItem {
  label: string
  href?: string
}

export interface PageHeaderProps {
  /** 语义化主标题（渲染为真 <h1>，满足页面标题与 E2E 断言） */
  title: ReactNode
  /** 标题右侧数量标或状态徽标 */
  badge?: ReactNode
  /** 可选副信息（仅在确有业务上下文时传简短一行） */
  subtitle?: ReactNode
  /** 子页/详情页面包屑 */
  breadcrumbs?: BreadcrumbItem[]
  /** 左侧额外元信息（如单号、日期等） */
  meta?: ReactNode
  /** 右侧主操作区 */
  actions?: ReactNode
  /** 底部可选内嵌页签（如 Tabs 或分段筛选条） */
  footer?: ReactNode
  /** 是否显示底部细分割线，默认 false */
  divider?: boolean
  className?: string
}

/**
 * 全站统一页头：Ant Design Typography.Title（level 3 / 24px，渲染真 <h1>）+ 面包屑 + 操作区。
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
  const hasGlobalBreadcrumb = useHasBreadcrumbProvider()
  // 在 AppShell 内传了自定义 breadcrumbs 时自动提升到顶部全局面包屑，避免出现双面包屑
  useBreadcrumbItems(hasGlobalBreadcrumb ? breadcrumbs : undefined)

  return (
    <header className={className}>
      {!hasGlobalBreadcrumb && breadcrumbs && breadcrumbs.length > 0 && (
        <Breadcrumb
          aria-label="面包屑导航"
          style={{ marginBottom: 8 }}
          items={breadcrumbs.map((crumb, idx) => {
            const isLast = idx === breadcrumbs.length - 1
            return {
              title:
                crumb.href && !isLast ? (
                  <Link href={crumb.href}>{crumb.label}</Link>
                ) : (
                  crumb.label
                ),
            }
          })}
        />
      )}

      <Flex wrap align="center" justify="space-between" gap={12}>
        <Flex align="center" gap={8} wrap style={{ minWidth: 0 }}>
          {/*
            必须用真 `<h1>`：antd v6 的 Typography.Title 会用 level 生成标签
            （`h${level}`）并覆盖传入的 component，`level={3} component="h1"` 实际渲染 `<h3>`，
            导致「页面无 h1」。视觉仍取 DESIGN §3.7 的 page 档（--fs-page = 24px / 600 / 1.25）。
          */}
          <h1 className="m-0 text-[length:var(--fs-page)] font-semibold leading-tight text-[var(--text-primary)]">
            {title}
          </h1>
          {badge}
        </Flex>
        {actions && (
          <Flex align="center" gap={8} wrap>
            {actions}
          </Flex>
        )}
      </Flex>

      {subtitle && (
        <Typography.Paragraph type="secondary" style={{ margin: '4px 0 0' }}>
          {subtitle}
        </Typography.Paragraph>
      )}

      {meta && (
        <Typography.Text type="secondary" style={{ display: 'block', marginTop: 4 }}>
          {meta}
        </Typography.Text>
      )}

      {divider && <Divider style={{ margin: '12px 0' }} />}

      {footer && <div style={{ marginTop: 12 }}>{footer}</div>}
    </header>
  )
}