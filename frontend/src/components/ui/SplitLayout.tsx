'use client'

import type { ReactNode } from 'react'

export interface SplitLayoutProps {
  /** 左侧树 / 导航栏 */
  sidebar: ReactNode
  /** 右侧主内容区 */
  main: ReactNode
  /** 左侧宽度（桌面端），默认 260px */
  sidebarWidth?: number
  /** 左侧顶部极简标题 */
  sidebarTitle?: ReactNode
  /** 左侧顶部操作 */
  sidebarExtra?: ReactNode
  className?: string
}

/**
 * 全站统一左树右表 / 左右分栏框架
 */
export function SplitLayout({
  sidebar,
  main,
  sidebarWidth = 260,
  sidebarTitle,
  sidebarExtra,
  className = '',
}: SplitLayoutProps) {
  return (
    <div className={`flex flex-col gap-4 lg:flex-row lg:items-start ${className}`}>
      <aside
        className="io-card w-full shrink-0 overflow-hidden lg:sticky lg:top-0"
        style={{ maxWidth: '100%' }}
      >
        <div className="hidden lg:block" style={{ width: sidebarWidth }}>
          {(sidebarTitle || sidebarExtra) && (
            <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3.5 py-2.5">
              {sidebarTitle && (
                <span className="truncate text-[13.5px] font-semibold text-[var(--text-primary)]">
                  {sidebarTitle}
                </span>
              )}
              {sidebarExtra}
            </div>
          )}
          <div className="max-h-[calc(100vh-190px)] overflow-y-auto p-2.5">{sidebar}</div>
        </div>
        <div className="block p-3 lg:hidden">{sidebar}</div>
      </aside>

      <div className="min-w-0 flex-1">{main}</div>
    </div>
  )
}
