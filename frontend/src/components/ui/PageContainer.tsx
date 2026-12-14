'use client'

import type { ReactNode } from 'react'

export type PageContainerVariant = 'list' | 'dashboard' | 'detail' | 'form' | 'full'

export interface PageContainerProps {
  children: ReactNode
  /**
   * 页面语义类型：
   * - list / dashboard / detail / full：满宽
   * - form：限宽 960，避免长表单在高分辨率下横向拉散
   * 页面间距统一 space-y-4，外层 padding 由 AppShell 提供（24px），页面内不再叠加。
   */
  variant?: PageContainerVariant
  id?: string
  className?: string
}

const VARIANT_WIDTH_CLASS: Record<PageContainerVariant, string> = {
  list: '',
  dashboard: '',
  detail: '',
  form: 'max-w-[960px]',
  full: '',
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
      data-page-variant={variant}
      className={`w-full space-y-4 ${VARIANT_WIDTH_CLASS[variant]} ${className}`.trim()}
    >
      {children}
    </div>
  )
}