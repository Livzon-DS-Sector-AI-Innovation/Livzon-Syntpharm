'use client'

import type { ReactNode } from 'react'

export type PageContainerVariant = 'list' | 'dashboard' | 'detail' | 'form' | 'full'

export interface PageContainerProps {
  children: ReactNode
  /**
   * 布局宽度策略：
   * - list: 台账列表页（宽屏延展，最大 1520px）
   * - dashboard: 概览看板页（1400px 均衡留白）
   * - detail: 详情页（1280px 最佳阅读宽度）
   * - form: 表单/设置页（1040px 聚焦录入）
   * - full: 100% 全宽（适合左树右表、图谱、编辑器工作台）
   */
  variant?: PageContainerVariant
  id?: string
  className?: string
}

const MAX_WIDTH_CLASS: Record<PageContainerVariant, string> = {
  list: 'max-w-[1520px]',
  dashboard: 'max-w-[1400px]',
  detail: 'max-w-[1280px]',
  form: 'max-w-[1040px]',
  full: 'max-w-none',
}

export function PageContainer({
  children,
  variant = 'list',
  id,
  className = '',
}: PageContainerProps) {
  return (
    <div
      id={id}
      className={`io-view-enter mx-auto w-full space-y-4 ${MAX_WIDTH_CLASS[variant]} ${className}`}
    >
      {children}
    </div>
  )
}
