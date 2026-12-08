'use client'

import type { ReactNode } from 'react'

export interface SectionCardProps {
  title?: ReactNode
  /** 标题右侧极简副信息（如数量统计） */
  meta?: ReactNode
  /** 右侧操作区 */
  extra?: ReactNode
  children: ReactNode
  /** 是否移除内容区内边距（适合内嵌表格或全幅列表） */
  noPadding?: boolean
  /** 底部操作或汇总条 */
  footer?: ReactNode
  id?: string
  className?: string
  bodyClassName?: string
}

/**
 * IntelliOne 统一内容区块卡片：
 * 干净 1px 边框 + 清晰层次表面，原生支持亮/暗模式。
 */
export function SectionCard({
  title,
  meta,
  extra,
  children,
  noPadding = false,
  footer,
  id,
  className = '',
  bodyClassName = '',
}: SectionCardProps) {
  const hasHeader = Boolean(title || meta || extra)

  return (
    <section
      id={id}
      className={`io-card flex min-w-0 flex-col overflow-hidden ${className}`}
    >
      {hasHeader && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 px-4 pt-4 md:px-5 ${
            noPadding ? 'pb-3 border-b border-[var(--border-subtle)]' : 'pb-1'
          }`}
        >
          <div className="flex min-w-0 items-baseline gap-2.5">
            {title && (
              <h2 className="m-0 truncate text-[14.5px] font-semibold text-[var(--text-primary)]">
                {title}
              </h2>
            )}
            {meta && (
              <span className="tabular-nums-strict shrink-0 text-[12px] text-[var(--text-tertiary)]">
                {meta}
              </span>
            )}
          </div>
          {extra && <div className="flex shrink-0 items-center gap-2">{extra}</div>}
        </div>
      )}

      <div className={`min-w-0 flex-1 ${noPadding ? '' : 'p-4 md:p-5'} ${bodyClassName}`}>
        {children}
      </div>

      {footer && (
        <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50 px-4 py-2.5 md:px-5">
          {footer}
        </div>
      )}
    </section>
  )
}
