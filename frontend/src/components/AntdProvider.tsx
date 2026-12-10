'use client'

import dayjs from 'dayjs'
import 'dayjs/locale/zh-cn'

dayjs.locale('zh-cn')

interface AntdProviderProps {
  children: React.ReactNode
}

/**
 * 保留组件导出以兼容 (dashboard)/layout 与 change-password 等现有调用方。
 * 动态主题的 ConfigProvider 与 App 已统一收口至根布局 Providers，避免多层嵌套重置主题令牌。
 */
export function AntdProvider({ children }: AntdProviderProps) {
  return <>{children}</>
}
