'use client'

import type { ReactNode } from 'react'
import Link from 'next/link'
import { Breadcrumb, Divider, Flex, Typography } from 'antd'
import { useBreadcrumbItems, useHasBreadcrumbProvider } from '@/lib/menu/breadcrumb-context'

export interface BreadcrumbItem {
  label: string
  href?: string
}

export interface PageHeaderProps {
  /** 语义化主标题（渲染为真 <h1>，满足页面标题与 E2E 断言） */
  title: ReactNode
  /** 标题右侧数量标或状态徽标 */
  badge?: ReactNode
  /** 可选副信息（色带形态下为一行的说明） */
  subtitle?: ReactNode
  /** 子页/详情页面包屑 */
  breadcrumbs?: BreadcrumbItem[]
  /** 左侧额外元信息（如单号、日期等） */
  meta?: ReactNode
  /** 右侧主操作区 */
  actions?: ReactNode
  /** 底部可选内嵌页签（如 Tabs 或分段筛选条） */
  footer?: ReactNode
  /**
   * 页头形态（DESIGN.md §8.7）：
   * - band（默认）：浅 tint 色带 + 14px 圆角 + 右缘渐隐斜纹丝带，标题 28px
   * - plain：无底色的纯文字页头，仅用于色带会与容器打架的场景（如卡内嵌页头）
   */
  variant?: 'band' | 'plain'
  /** 是否显示底部细分割线，默认 false */
  divider?: boolean
  className?: string
}

/**
 * 全站统一页头：色带（band）+ 真 <h1> + 面包屑 + 操作区。
 *
 * 色带是「全页唯一页头」的视觉锚点：进入任何模块的任何页面，标题位置、底色、
 * 圆角与丝带位置都一致，页面只换标题、说明与右侧操作。
 */
export function PageHeader({
  title,
  badge,
  subtitle,
  breadcrumbs,
  meta,
  actions,
  footer,
  variant = 'band',
  divider = false,
  className = '',
}: PageHeaderProps) {
  const hasGlobalBreadcrumb = useHasBreadcrumbProvider()
  // 在 AppShell 内传了自定义 breadcrumbs 时自动提升到顶部全局面包屑，避免出现双面包屑
  useBreadcrumbItems(hasGlobalBreadcrumb ? breadcrumbs : undefined)

  const isBand = variant === 'band'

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

      <div
        className={
          isBand
            ? 'relative overflow-hidden rounded-[var(--radius-header)] border border-[var(--brand-border-tint)] bg-[var(--brand-header-tint)]'
            : ''
        }
      >
        {/* 右缘渐隐斜纹丝带：纯装饰，不进无障碍树 */}
        {isBand && (
          <span
            aria-hidden
            className="io-header-ribbon pointer-events-none absolute inset-y-0 right-0 w-[280px]"
          />
        )}

        <div className={isBand ? 'relative px-6 py-4' : ''}>
          <Flex wrap align="center" justify="space-between" gap={12}>
            <Flex align="center" gap={8} wrap style={{ minWidth: 0 }}>
              {/*
                必须用真 `<h1>`：antd v6 的 Typography.Title 会用 level 生成标签
                （`h${level}`）并覆盖传入的 component，`level={3} component="h1"` 实际渲染 `<h3>`，
                导致「页面无 h1」。视觉取 DESIGN §3.7 的 page 档（plain 24 / band 28）。
              */}
              <h1
                className={`m-0 font-semibold leading-tight text-[var(--text-primary)] ${
                  isBand
                    ? 'text-[length:var(--fs-page-band)]'
                    : 'text-[length:var(--fs-page)]'
                }`}
              >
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
            <Typography.Paragraph
              type="secondary"
              className={isBand ? 'line-clamp-1' : undefined}
              style={{ margin: isBand ? '6px 0 0' : '4px 0 0' }}
            >
              {subtitle}
            </Typography.Paragraph>
          )}

          {meta && (
            <Typography.Text type="secondary" style={{ display: 'block', marginTop: 4 }}>
              {meta}
            </Typography.Text>
          )}

          {footer && <div style={{ marginTop: 12 }}>{footer}</div>}
        </div>
      </div>

      {divider && <Divider style={{ margin: '12px 0' }} />}
    </header>
  )
}