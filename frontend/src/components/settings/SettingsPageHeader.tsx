import type { ReactNode } from 'react'
import { PageHeader } from '@/components/ui'

interface SettingsPageHeaderProps {
  /** 页面主标题（强制 h1） */
  title: ReactNode
  /** @deprecated 新设计规范下默认隐藏冗长说明，保持界面克制 */
  description?: ReactNode
  /** 右侧操作区 */
  extra?: ReactNode
}

/**
 * 系统管理各页面统一的极简页头（委托公共组件样式库 PageHeader）。
 */
export function SettingsPageHeader({ title, extra }: SettingsPageHeaderProps) {
  return <PageHeader title={title} actions={extra} className="mb-4" />
}
