'use client'

import type { ReactNode } from 'react'
import { Card, Flex, Typography, theme } from 'antd'

/** 区块色调（由调用方给类名，组件只负责布局，不在 UI 层写死色值） */
export interface SectionCardTone {
  /** 左侧 3px 色条 */
  bar: string
  /** 标题区底色 */
  headerBg: string
  /** 图标块底色 + 图标颜色 */
  iconBox: string
}

export interface SectionCardProps {
  title?: ReactNode
  /** 标题右侧副信息（如数量统计） */
  meta?: ReactNode
  /** 右侧操作区 */
  extra?: ReactNode
  children: ReactNode
  /** 是否移除内容区内边距（适合内嵌表格或全幅列表） */
  noPadding?: boolean
  /** 兼容旧签名：语义上等价于卡片可交互，由 antd Card 默认形态承载 */
  interactive?: boolean
  /** 底部操作或汇总条 */
  footer?: ReactNode
  id?: string
  className?: string
  bodyClassName?: string
  /** 标题区图标（传入后启用「色条 + 图标 + 副标题」形态） */
  icon?: ReactNode
  /** 标题下方副标题 */
  subtitle?: ReactNode
  /** 标题右侧徽标（如待办标签） */
  badge?: ReactNode
  /** 标题区色调；不传则用中性态 */
  tone?: SectionCardTone
  /** 作为详情锚点时预留顶部滚动间距 */
  scrollMargin?: boolean
}

/**
 * 全站统一内容区块卡片（Ant Design Card 原生形态）。
 */
export function SectionCard({
  title,
  meta,
  extra,
  children,
  noPadding = false,
  interactive = false,
  footer,
  id,
  className = '',
  bodyClassName = '',
  icon,
  subtitle,
  badge,
  tone,
  scrollMargin = false,
}: SectionCardProps) {
  const { token } = theme.useToken()
  const hasHeader = Boolean(title || meta || extra)

  // 「色条 + 图标 + 副标题」形态：详情页板块使用；未传新属性时仍走 antd Card，保持存量页面不变
  if (icon || subtitle || badge || tone) {
    const footerNode = footer && (
      <div
        style={{
          marginTop: 16,
          paddingTop: 12,
          borderTop: `1px solid ${token.colorBorderSecondary}`,
        }}
      >
        {footer}
      </div>
    )
    return (
      <section
        id={id}
        className={`relative overflow-hidden rounded-[var(--radius-panel)] border border-[var(--color-hairline)] bg-[var(--color-canvas)]${scrollMargin ? ' scroll-mt-6' : ''}${className ? ` ${className}` : ''}`}
      >
        {tone && <span className={`absolute inset-y-0 left-0 w-[3px] ${tone.bar}`} aria-hidden />}
        {/* 对齐 antd Card head：左右 padding 24（headerPadding = paddingLG），上下留白由两行内容自然撑开 */}
        <header
          className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-[var(--color-hairline)] px-6 py-3 ${tone?.headerBg ?? ''}`}
        >
          <div className="flex min-w-0 items-center gap-2">
            {icon && (
              <span
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[length:var(--fs-body)] ${tone?.iconBox ?? ''}`}
                aria-hidden
              >
                {icon}
              </span>
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <h2 className="m-0 text-[length:var(--fs-title)] font-semibold leading-5 text-[var(--color-ink)]">
                  {title}
                </h2>
                {meta && <Typography.Text type="secondary">{meta}</Typography.Text>}
                {badge}
              </div>
              {subtitle && (
                <p className="m-0 mt-0.5 text-[length:var(--fs-body)] leading-5 text-[var(--color-slate)]">
                  {subtitle}
                </p>
              )}
            </div>
          </div>
          {extra && <div className="flex flex-wrap items-center justify-end gap-2">{extra}</div>}
        </header>
        {/* 对齐 antd Card body：padding 24（bodyPadding = paddingLG） */}
        <div className={noPadding ? '' : 'px-6 py-6'}>{children}</div>
        {footerNode}
      </section>
    )
  }

  return (
    <Card
      id={id}
      hoverable={interactive}
      className={className}
      title={
        hasHeader ? (
          <Flex align="center" gap={8} wrap>
            {title}
            {meta && <Typography.Text type="secondary">{meta}</Typography.Text>}
          </Flex>
        ) : undefined
      }
      extra={extra}
      styles={{ body: { padding: noPadding ? 0 : undefined } }}
    >
      <div className={bodyClassName}>{children}</div>
      {footer && (
        <div
          style={{
            marginTop: 16,
            paddingTop: 12,
            borderTop: `1px solid ${token.colorBorderSecondary}`,
          }}
        >
          {footer}
        </div>
      )}
    </Card>
  )
}